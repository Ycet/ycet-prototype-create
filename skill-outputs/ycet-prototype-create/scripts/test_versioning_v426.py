"""v5.2.0 原型名称命名、版本归档与工作台扫描回归。"""
import hashlib
import tempfile
import unittest
from pathlib import Path

from build_prototype import (BuildError, artifact_version, build, clean_prototype_name,
                             family_files, parse_artifact_name)
from prototype_workbench import Workspace, is_output_backup

NAME = '定时器'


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

    def test_first_generation_uses_prototype_name_and_version(self):
        for kind, suffix in (('pages', 'pages'), ('demo', 'demo'), ('nonframe', 'nonframe')):
            with self.subTest(kind=kind):
                output = build(fixture(kind), self.root, name=NAME)
                self.assertEqual(f'定时器_{suffix}_v1.html', output.name)
                self.assertIn('"artifactVersion":1', output.read_text())
                self.assertEqual(output.parent, self.outputs.resolve())
        direction = build(fixture('direction'), self.root)
        self.assertEqual('design-direction_v1.html', direction.name)

    def test_name_argument_is_used_and_trimmed(self):
        output = build(fixture('demo'), self.root, name='  睡眠伴侣  ')
        self.assertEqual('睡眠伴侣_demo_v1.html', output.name)
        self.assertEqual('睡眠伴侣', clean_prototype_name(' 睡眠伴侣 '))

    def test_missing_or_invalid_name_rejected(self):
        for name in (None, '', '   ', 'a/b', 'x:y'):
            with self.subTest(name=name):
                with self.assertRaises(BuildError):
                    build(fixture('demo'), self.root, name=name)

    def test_upgrade_moves_old_version_to_fixed_backup_folder(self):
        first = build(fixture('demo'), self.root, name=NAME)
        first_bytes = first.read_bytes()
        second = build(fixture('demo'), self.root, 'iterate')
        self.assertEqual('定时器_demo_v2.html', second.name)
        backup = self.outputs / 'backup/prototype-demo/定时器_demo_v1.html'
        self.assertTrue(backup.is_file())
        self.assertEqual(first_bytes, backup.read_bytes())
        third = build(fixture('demo'), self.root, 'iterate')
        self.assertEqual('定时器_demo_v3.html', third.name)
        self.assertEqual({'定时器_demo_v1.html', '定时器_demo_v2.html'}, {p.name for p in backup.parent.iterdir()})
        self.assertEqual(['定时器_demo_v3.html'], [p.name for p in self.outputs.glob('定时器_demo*.html')])

    def test_each_family_keeps_own_number(self):
        build(fixture('pages'), self.root, name=NAME)
        build(fixture('demo'), self.root, name=NAME)
        demo_next = build(fixture('demo'), self.root, 'iterate')
        self.assertEqual('定时器_demo_v2.html', demo_next.name)
        self.assertEqual('定时器_pages_v1.html', (self.outputs / '定时器_pages_v1.html').name)
        self.assertFalse((self.outputs / 'backup/prototype-pages').exists())
        direction = build(fixture('direction'), self.root)
        direction_next = build(fixture('direction'), self.root, 'iterate')
        self.assertEqual('design-direction_v1.html', direction.name)
        self.assertEqual('design-direction_v2.html', direction_next.name)
        self.assertTrue((self.outputs / 'backup/design-direction/design-direction_v1.html').is_file())

    def test_manual_rename_prefix_is_followed_on_iterate(self):
        first = build(fixture('demo'), self.root, name=NAME)
        renamed = first.with_name('睡眠伴侣_demo_v1.html')
        first.rename(renamed)
        following = build(fixture('demo'), self.root, 'iterate', renamed.name)
        self.assertEqual('睡眠伴侣_demo_v2.html', following.name)
        self.assertTrue((self.outputs / 'backup/prototype-demo/睡眠伴侣_demo_v1.html').is_file())

    def test_manual_rename_prefix_is_discovered_without_target(self):
        first = build(fixture('pages'), self.root, name=NAME)
        first.rename(first.with_name('睡眠伴侣_pages_v1.html'))
        following = build(fixture('pages'), self.root, 'iterate')
        self.assertEqual('睡眠伴侣_pages_v2.html', following.name)

    def test_wrong_type_suffix_is_corrected_on_iterate(self):
        first = build(fixture('demo'), self.root, name=NAME)
        wrong = first.with_name('定时器_pages_v1.html')
        first.rename(wrong)
        following = build(fixture('demo'), self.root, 'iterate', wrong.name)
        # 后续以本次实际类型（demo）纠正后缀，并从被改名文件的 v1 继续递增。
        self.assertEqual('定时器_demo_v2.html', following.name)
        self.assertTrue((self.outputs / 'backup/prototype-demo/定时器_pages_v1.html').is_file())

    def test_manual_version_number_is_respected(self):
        first = build(fixture('demo'), self.root, name=NAME)
        renamed = first.with_name('定时器_demo_v8.html')
        first.rename(renamed)
        following = build(fixture('demo'), self.root, 'iterate', renamed.name)
        self.assertEqual('定时器_demo_v9.html', following.name)
        self.assertIn('"artifactVersion":9', following.read_text())
        self.assertFalse(renamed.exists())

    def test_overwrite_keeps_version_and_corrects_suffix(self):
        first = build(fixture('demo'), self.root, name=NAME)
        wrong = first.with_name('睡眠伴侣_pages_v1.html')
        first.rename(wrong)
        digest = hashlib.sha256(wrong.read_bytes()).hexdigest()
        output = build(fixture('demo'), self.root, 'overwrite', wrong.name, digest)
        self.assertEqual('睡眠伴侣_demo_v1.html', output.name)
        self.assertIn('"artifactVersion":1', output.read_text())
        self.assertFalse(wrong.exists())

    def test_multiple_families_require_explicit_target(self):
        build(fixture('pages'), self.root, name='定时器')
        build(fixture('pages'), self.root, name='睡眠伴侣')
        with self.assertRaises(BuildError):
            build(fixture('pages'), self.root, 'iterate')

    def test_create_rejects_existing_family_of_same_name(self):
        build(fixture('pages'), self.root, name=NAME)
        with self.assertRaises(BuildError):
            build(fixture('pages'), self.root, name=NAME)
        # 同一名称的不同类型互不影响。
        build(fixture('demo'), self.root, name=NAME)

    def test_legacy_names_continue_and_archive_to_fixed_folder(self):
        self.outputs.mkdir()
        legacy = self.outputs / 'prototype-pages.html'
        legacy.write_text('历史版本')
        next_version = build(fixture(), self.root, 'iterate')
        self.assertEqual('prototype-pages_v2.html', next_version.name)
        self.assertEqual('历史版本', (self.outputs / 'backup/prototype-pages/prototype-pages.html').read_text())
        self.assertEqual(['prototype-pages_v2.html'], [p.name for p in self.outputs.glob('prototype-pages*.html')])

    def test_legacy_overwrite_keeps_path_and_version(self):
        build(fixture('demo'), self.root, name=NAME)
        legacy = self.outputs / 'prototype-demo-v2.html'
        legacy.write_text('旧内容')
        digest = hashlib.sha256(legacy.read_bytes()).hexdigest()
        output = build(fixture('demo'), self.root, 'overwrite', legacy.name, digest)
        self.assertEqual(legacy.name, output.name)
        self.assertIn('"artifactVersion":2', output.read_text())

    def test_artifact_version_accepts_new_and_legacy_names(self):
        for name, version in (('定时器_pages_v1.html', 1), ('睡眠伴侣_demo_v12.html', 12), ('prototype-pages_v1.html', 1), ('design-direction.html', 1), ('prototype-nonframe-v3.html', 3)):
            with self.subTest(name=name):
                self.assertEqual(version, artifact_version(name))

    def test_parse_artifact_name_classifies_new_and_legacy(self):
        named = parse_artifact_name('定时器_demo_v3.html')
        self.assertEqual(('named', 'demo', '定时器', 3), (named['style'], named['kind'], named['name'], named['version']))
        legacy = parse_artifact_name('prototype-pages_v2.html')
        self.assertEqual(('legacy', 'pages', 2), (legacy['style'], legacy['kind'], legacy['version']))
        direction = parse_artifact_name('design-direction_v1.html')
        self.assertEqual(('direction', 'direction'), (direction['style'], direction['kind']))
        self.assertIsNone(parse_artifact_name('未命名.html'))

    def test_family_scan_ignores_backup_directory(self):
        self.outputs.mkdir()
        (self.outputs / '定时器_pages_v2.html').write_text('现行')
        (self.outputs / 'backup/prototype-pages').mkdir(parents=True)
        (self.outputs / 'backup/prototype-pages/定时器_pages_v1.html').write_text('备份')
        self.assertEqual([(2, (self.outputs / '定时器_pages_v2.html'))], family_files(self.outputs, '定时器_pages'))


class WorkbenchScanTests(unittest.TestCase):
    def test_named_and_backup_files_are_registered(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            outputs = project / 'prototype/outputs'
            (outputs / 'backup/prototype-pages').mkdir(parents=True)
            (outputs / '定时器_pages_v1.html').write_text('<!doctype html><html lang="zh-CN"><body><p>现行</p></body></html>')
            (outputs / 'backup/prototype-pages/定时器_pages.html').write_text('<!doctype html><html lang="zh-CN"><body><p>备份</p></body></html>')
            self.assertTrue(is_output_backup(outputs / 'backup/prototype-pages/定时器_pages.html', project / 'prototype'))
            self.assertFalse(is_output_backup(outputs / '定时器_pages_v1.html', project / 'prototype'))
            workspace = Workspace(project)
            records = {record['path']: record for record in workspace.public()['files']}
            self.assertIn('prototype/outputs/定时器_pages_v1.html', records)
            self.assertIn('prototype/outputs/backup/prototype-pages/定时器_pages.html', records)
            self.assertFalse(records['prototype/outputs/定时器_pages_v1.html']['backup'])
            self.assertTrue(records['prototype/outputs/backup/prototype-pages/定时器_pages.html']['backup'])


if __name__ == '__main__':
    unittest.main()
