#!/usr/bin/env python3
"""产品页面可见文案审查：只扫描 section.ycet-page 内部，提示原型说明性文案。

输出 warning 供改写；脚本不替代人工判断，也不代表浏览器验收通过。
用法：python scripts/copy_audit.py prototype/outputs/prototype-demo_v1.html
"""
import argparse
import json
import re
import sys
from html.parser import HTMLParser

# 明确属于原型说明、交互教学或占位内容的写法，命中即必须改写。
HARD_RULES = [
    ('交互说明', re.compile(r'点击(?:这里|此处)(?:查看|体验|跳转|进入|打开)?|点击查看效果|点击体验|点击后(?:跳转|会|可|查看|进入)|点了(?:就|会)|(?:左右|上下)滑动(?:查看|查看更多|试试|切换)')),
    ('功能解释', re.compile(r'这里(?:用于|可以|放置|展示|填写|查看|设置)|此处(?:可以|用于|需要|展示|放置|填写|编辑)|该(?:模块|功能|页面)支持|通过(?:此|这个)功能|本页(?:展示|用于|说明)|用于(?:展示|说明|演示)')),
    ('原型注释', re.compile(r'页面说明|功能演示|交互示意|设计备注|开发说明|设计说明|原型说明|原型演示|演示状态|演示模式|示例页面')),
    ('占位内容', re.compile(r'待补充|待完善|待优化|暂未开放|敬请期待|这里放置|此处放置|占位(?:图|内容|文字)|示例内容|示例文本|示例图片|Lorem ipsum')),
    ('开发者提示', re.compile(r'开发时(?:注意|需要)|此处需要|建议用户|产品经理|设计师(?:请|注意)')),
]
# 需要人工判断的可疑词：真实业务提示可能合理出现，只提示不改写。
REVIEW = re.compile(r'请注意|提示[:：]|说明[:：]|点击|滑动|长按|演示|示例|原型|占位')
SKIP_TAGS = {'script', 'style', 'noscript', 'template'}
VISIBLE_ATTRS = ('placeholder',)


def clean(value):
    return re.sub(r'\s+', ' ', str(value)).strip()


class PageTextParser(HTMLParser):
    """收集产品页面节点内的可见文字与占位符，忽略展示壳和脚本样式。"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.pages = []
        self.stack = []
        self.page_depth = 0
        self.skip = 0

    def current(self):
        return self.pages[-1] if self.pages and self.page_depth else None

    def add(self, value):
        page = self.current()
        text = clean(value)
        if page is not None and text and text not in page['texts']:
            page['texts'].append(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.stack.append(tag)
        if tag in SKIP_TAGS:
            self.skip += 1
            return
        if tag == 'section' and 'data-ycet-page-id' in attrs and not self.page_depth:
            self.pages.append({'id': attrs['data-ycet-page-id'], 'label': attrs.get('aria-label') or attrs['data-ycet-page-id'], 'texts': []})
            self.page_depth = len(self.stack)
        if not self.page_depth:
            return
        for name in VISIBLE_ATTRS:
            if attrs.get(name):
                self.add(attrs[name])
        if tag == 'input' and (attrs.get('type') or '').lower() in ('submit', 'button') and attrs.get('value'):
            self.add(attrs['value'])

    def handle_startendtag(self, tag, attrs):
        # 自闭合标签不进入栈，但仍需收集其可见属性。
        attrs = dict(attrs)
        if self.page_depth and tag not in SKIP_TAGS:
            for name in VISIBLE_ATTRS:
                if attrs.get(name):
                    self.add(attrs[name])
            if tag == 'input' and (attrs.get('type') or '').lower() in ('submit', 'button') and attrs.get('value'):
                self.add(attrs['value'])

    def handle_data(self, data):
        if self.page_depth and not self.skip:
            self.add(data)

    def handle_endtag(self, tag):
        if tag in SKIP_TAGS and self.skip:
            self.skip -= 1
        if tag in self.stack:
            while self.stack and self.stack[-1] != tag:
                self.stack.pop()
            if self.stack:
                self.stack.pop()
        if self.page_depth and len(self.stack) < self.page_depth:
            self.page_depth = 0


def scan(source):
    """解析 HTML，返回（页面列表，命中列表）。只检查产品页面节点内部文字。"""
    parser = PageTextParser()
    parser.feed(source)
    parser.close()
    hits = []
    for page in parser.pages:
        for text in page['texts']:
            for rule, pattern in HARD_RULES:
                match = pattern.search(text)
                if match:
                    hits.append({'page': page['id'], 'label': page['label'], 'rule': rule, 'match': match.group(0), 'text': text})
                    break
    return parser.pages, hits


def review_candidates(pages):
    """列出需要人工判断的可疑文字，避免把真实业务提示误判为说明。"""
    found = []
    for page in pages:
        for text in page['texts']:
            match = REVIEW.search(text)
            if match:
                found.append({'page': page['id'], 'match': match.group(0), 'text': text})
    return found


def main(argv=None):
    parser = argparse.ArgumentParser(description='审查产品页面可见文案中的原型说明性文字')
    parser.add_argument('html', help='待审查的 HTML 文件')
    parser.add_argument('--json', action='store_true', help='以 JSON 输出结果')
    parser.add_argument('--review', action='store_true', help='同时列出需要人工判断的可疑文字')
    args = parser.parse_args(argv)
    from pathlib import Path
    source = Path(args.html).read_text(encoding='utf-8')
    pages, hits = scan(source)
    review = review_candidates(pages) if args.review else []
    if args.json:
        print(json.dumps({'pages': [{'id': page['id'], 'label': page['label'], 'texts': page['texts']} for page in pages], 'issues': hits, 'review': review}, ensure_ascii=False, indent=2))
    else:
        if not pages:
            print('[SKIP] 未找到 section[data-ycet-page-id] 产品页面节点，需按 shared-ui-authenticity.md 人工审查')
        for hit in hits:
            print(f'[FAIL] {hit["rule"]}：页面 {hit["label"]}（{hit["page"]}）「{hit["match"]}」→ {hit["text"][:80]}')
        if review:
            for item in review:
                print(f'[REVIEW] 页面 {item["page"]}「{item["match"]}」→ {item["text"][:60]}')
        if pages and not hits:
            print(f'[OK] {len(pages)} 个产品页面未命中原型说明性文案写法；仍需人工确认业务文案真实性')
    return 1 if hits else 0


if __name__ == '__main__':
    sys.exit(main())
