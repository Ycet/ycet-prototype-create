"""v4.2.5 产品页面文案真实性契约：审查脚本、展示壳与构建结果回归。"""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from build_prototype import render
from copy_audit import main, review_candidates, scan
from test_presentation_v424 import fixture


def page(body, page_id='home', label='首页'):
    return f'<html><body><p>页面导航</p><section class="ycet-page" data-ycet-page-id="{page_id}" aria-label="{label}">{body}</section></body></html>'


class AuditTests(unittest.TestCase):
    def test_clean_product_copy(self):
        pages, hits = scan(page('<h1>我的订单</h1><p>暂无订单，去逛逛吧。</p><input placeholder="搜索订单">'))
        self.assertEqual(['home'], [p['id'] for p in pages])
        self.assertEqual([], hits)

    def test_each_rule_is_detected(self):
        cases = [('交互说明', '<p>点击这里查看订单详情</p>'), ('交互说明', '<p>左右滑动查看更多</p>'), ('功能解释', '<p>这里用于展示推荐商品</p>'), ('原型注释', '<p>页面说明：这是首页</p>'), ('占位内容', '<p>功能暂未开放</p>'), ('开发者提示', '<p>开发时注意按钮宽度</p>')]
        for rule, body in cases:
            with self.subTest(rule=rule):
                _, hits = scan(page(body))
                self.assertEqual(1, len(hits))
                self.assertEqual(rule, hits[0]['rule'])

    def test_shell_text_is_ignored(self):
        source = '<html><body><nav>交互演示 选择页面浏览原型 页面中的操作保留演示状态</nav><section class="ycet-page" data-ycet-page-id="home"><h1>首页</h1></section></body></html>'
        _, hits = scan(source)
        self.assertEqual([], hits)

    def test_visible_attributes_are_scanned(self):
        _, hits = scan(page('<input placeholder="点击这里搜索订单">'))
        self.assertEqual('交互说明', hits[0]['rule'])
        _, hits = scan(page('<input type="button" value="点击体验">'))
        self.assertEqual('交互说明', hits[0]['rule'])

    def test_design_board_text_outside_page_is_ignored(self):
        source = '<html><body><section class="ycet-direction-summary"><p>点击体验这里的组件</p><p>组件说明：主要操作与次要操作有明确层级。</p></section><section class="ycet-page" data-ycet-page-id="home"><h1>记录</h1></section></body></html>'
        pages, hits = scan(source)
        self.assertEqual(1, len(pages))
        self.assertEqual([], hits)

    def test_real_business_notice_is_review_only(self):
        _, hits = scan(page('<p>请注意，删除后不可恢复。</p>'))
        self.assertEqual([], hits)
        pages, _ = scan(page('<p>请注意，删除后不可恢复。</p>'))
        self.assertTrue(any('请注意' in item['match'] for item in review_candidates(pages)))

    def test_cli_exit_codes_and_messages(self):
        with tempfile.TemporaryDirectory() as temp:
            dirty = Path(temp) / 'dirty.html'
            dirty.write_text(page('<p>点击这里查看详情</p>'), encoding='utf-8')
            clean = Path(temp) / 'clean.html'
            clean.write_text(page('<h1>订单详情</h1>'), encoding='utf-8')
            buffer = io.StringIO()
            with contextlib.redirect_stdout(buffer):
                self.assertEqual(1, main([str(dirty)]))
            self.assertIn('[FAIL]', buffer.getvalue())
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(0, main([str(clean)]))

    def test_unknown_structure_is_reported(self):
        with tempfile.TemporaryDirectory() as temp:
            plain = Path(temp) / 'plain.html'
            plain.write_text('<html><body><h1>没有产品页面节点</h1></body></html>', encoding='utf-8')
            buffer = io.StringIO()
            with contextlib.redirect_stdout(buffer):
                self.assertEqual(0, main([str(plain)]))
            self.assertIn('[SKIP]', buffer.getvalue())


class ShellTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def test_generated_shell_has_no_demo_copy(self):
        forbidden = ('交互演示', '静态原型', '选择页面浏览原型', '页面中的操作保留演示状态', 'ycet-nav-hint', 'ycet-card-description')
        for kind in ('pages', 'demo', 'nonframe'):
            with self.subTest(kind=kind):
                document = render(fixture(kind), self.root)
                for copy in forbidden:
                    self.assertNotIn(copy, document)
                _, hits = scan(document)
                self.assertEqual([], hits)

    def test_page_description_is_accepted_but_not_rendered(self):
        model = fixture('pages')
        model['pages'][0]['description'] = '浏览最近的生活片段'
        document = render(model, self.root)
        self.assertNotIn('浏览最近的生活片段', document)
        self.assertNotIn('description', document.split('id="ycet-metadata"')[1].split('</script>')[0])


if __name__ == '__main__':
    unittest.main(argv=['test_ui_copy_v425.py'])
