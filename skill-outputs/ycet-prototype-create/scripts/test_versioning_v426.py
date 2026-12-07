"""v4.2.6 文件命名、版本归档与工作台扫描回归。"""
import hashlib
import tempfile
import unittest
from pathlib import Path

from build_prototype import BuildError, artifact_version, build, family_files
from prototype_workbench import Workspace, is_output_backup


def fixture(kind='pages'):
    return {'type': kind, 'productPort': 'ios', 'pages': [{'id': 'home', 'label': '首页', 'html': '<h1>首页</h1>', 'css': '', 'js': ''}]}


class NamingTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.project = Path(self.temp.name)
        self.root = self.project / 'prototype'
        self.root.mkdir()
        self.outputs = self.root / 'outputs'

    def tearDown(self):
        self.temp.cleanup()

    def test_first_generation_uses_v1(self):
        for kind, stem in (('pages', 'prototype-pages'), ('demo', 'prototype-demo'), ('nonframe', 'prototype-nonframe'), ('direction', 'design-direction')):
            with self.subTest(kind=kind):
                output = build(fixture(kind), self.root)
                self.assertEqual(f'{stem}_v1.html', output.name)
                self.assertIn('"artifactVersion":1', output.read_text())
                self.assertEqual(output.parent, self.outputs.resolve())

    def test_upgrade_moves_old_version_to_family_backup(self):
        first = build(fixture(), self.root)
        first_bytes = first.read_bytes()
        second = build(fixture(), self.root, 'iterate')
        self.assertEqual('prototype-pages_v2.html', second.name)
        backup = self.outputs / 'backup/prototype-pages/prototype-pages_v1.html'
        self.assertTrue(backup.is_file())
        self.assertEqual(first_bytes, backup.read_bytes())
        third = build(fixture(), self.root, 'iterate')
        self.assertEqual('prototype-pages_v3.html', third.name)
        self.assertEqual({'prototype-pages_v1.html', 'prototype-pages_v2.html'}, {p.name for p in backup.parent.iterdir()})
        self.assertEqual(['prototype-pages_v3.html'], [p.name for p in self.outputs.glob('prototype-pages*.html')])

    def test_each_family_keeps_own_number(self):
        build(fixture('pages'), self.root)
        build(fixture('demo'), self.root)
        direction = build(fixture('direction'), self.root)
        self.assertEqual('design-direction_v1.html', direction.name)
        demo_next = build(fixture('demo'), self.root, 'iterate')
        self.assertEqual('prototype-demo_v2.html', demo_next.name)
        self.assertEqual('prototype-pages_v1.html', (self.outputs / 'prototype-pages_v1.html').name)
        self.assertFalse((self.outputs / 'backup/prototype-pages').exists())
        # 设计方向同样独立编号并归档，backup 目录名与类型基名一致。
        direction_next = build(fixture('direction'), self.root, 'iterate')
        self.assertEqual('design-direction_v2.html', direction_next.name)
        self.assertTrue((self.outputs / 'backup/design-direction/design-direction_v1.html').is_file())

    def test_legacy_names_continue_and_migrate_on_upgrade(self):
        self.outputs.mkdir()
        legacy = self.outputs / 'prototype-pages.html'
        legacy.write_text('历史版本')
        next_version = build(fixture(), self.root, 'iterate')
        self.assertEqual('prototype-pages_v2.html', next_version.name)
        self.assertEqual('历史版本', (self.outputs / 'backup/prototype-pages/prototype-pages.html').read_text())
        self.assertEqual(['prototype-pages_v2.html'], [p.name for p in self.outputs.glob('prototype-pages*.html')])

    def test_overwrite_legacy_file_keeps_path_and_version(self):
        self.outputs.mkdir()
        legacy = self.outputs / 'prototype-demo-v2.html'
        build(fixture('demo'), self.root)  # 先创建同类型的 v1，验证版本独立
        legacy.write_text('旧内容')
        digest = hashlib.sha256(legacy.read_bytes()).hexdigest()
        output = build(fixture('demo'), self.root, 'overwrite', legacy.name, digest)
        self.assertEqual(legacy.name, output.name)
        self.assertIn('"artifactVersion":2', output.read_text())
        self.assertFalse((self.outputs / 'backup/prototype-demo').exists())

    def test_create_rejects_existing_legacy_family(self):
        self.outputs.mkdir()
        (self.outputs / 'prototype-pages.html').write_text('历史版本')
        with self.assertRaises(BuildError):
            build(fixture(), self.root)

    def test_artifact_version_accepts_new_and_legacy_names(self):
        for name, version in (('prototype-pages_v1.html', 1), ('prototype-demo_v12.html', 12), ('design-direction.html', 1), ('prototype-nonframe-v3.html', 3)):
            with self.subTest(name=name):
                self.assertEqual(version, artifact_version(name))

    def test_family_scan_ignores_backup_directory(self):
        self.outputs.mkdir()
        (self.outputs / 'prototype-pages_v2.html').write_text('现行')
        (self.outputs / 'backup/prototype-pages').mkdir(parents=True)
        (self.outputs / 'backup/prototype-pages/prototype-pages_v1.html').write_text('备份')
        self.assertEqual([(2, (self.outputs / 'prototype-pages_v2.html'))], family_files(self.outputs, 'prototype-pages'))


class WorkbenchScanTests(unittest.TestCase):
    def test_backup_files_are_registered_with_flag(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            outputs = project / 'prototype/outputs'
            (outputs / 'backup/prototype-pages').mkdir(parents=True)
            (outputs / 'prototype-pages_v1.html').write_text('<!doctype html><html lang="zh-CN"><body><p>现行</p></body></html>')
            (outputs / 'backup/prototype-pages/prototype-pages.html').write_text('<!doctype html><html lang="zh-CN"><body><p>备份</p></body></html>')
            self.assertTrue(is_output_backup(outputs / 'backup/prototype-pages/prototype-pages.html', project / 'prototype'))
            self.assertFalse(is_output_backup(outputs / 'prototype-pages_v1.html', project / 'prototype'))
            workspace = Workspace(project)
            records = {item['name']: item for item in workspace.data['files']}
            # v5.0.0：outputs/backup/ 中的版本存档同样登记到工作区，并带 backup 标记。
            self.assertIn('prototype-pages_v1.html', records)
            self.assertIn('prototype-pages.html', records)
            self.assertFalse(records['prototype-pages_v1.html']['backup'])
            self.assertTrue(records['prototype-pages.html']['backup'])

    def test_refresh_prunes_deleted_project_files(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            outputs = project / 'prototype/outputs'
            outputs.mkdir(parents=True)
            kept = outputs / 'prototype-pages_v1.html'
            removed = outputs / 'prototype-demo_v1.html'
            kept.write_text('<!doctype html><html lang="zh-CN"><body><p>保留</p></body></html>')
            removed.write_text('<!doctype html><html lang="zh-CN"><body><p>删除</p></body></html>')
            workspace = Workspace(project)
            self.assertIn(removed.name, {item['name'] for item in workspace.data['files']})
            removed.unlink()
            # 默认扫描保留缺失登记，供用户显式清理。
            workspace.scan()
            self.assertIn(removed.name, {item['name'] for item in workspace.data['files']})
            # 刷新页面时以磁盘为准：新增文件登记，已删除文件记录移除。
            payload = workspace.scan(prune_missing=True)
            names = {item['name'] for item in payload['files']}
            self.assertIn(kept.name, names)
            self.assertNotIn(removed.name, names)
            self.assertEqual(1, len(payload['prunedFileIds']))


if __name__ == '__main__':
    unittest.main()
