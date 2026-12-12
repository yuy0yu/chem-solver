# -*- coding: utf-8 -*-
"""把 index.html 里 17 个 <script src="js/*.js"> 合并成一个 bundle.js。

关键约束：
1. 依赖顺序必须保持（core 先于 viz，templates 先于 viz...）
2. 每个文件都是独立 IIFE / 顶层赋值，直接拼接是安全的
3. 每个文件末尾补一个换行 + 分号，防止最后一个表达式没有分号导致拼接后语法错误
4. 用 sourceURL 注释保留原始文件边界，方便 DevTools 调试时定位
5. 保留 ocr.js 独立（2.2MB，本来就是按需加载，不能进首屏 bundle）
"""
import io, os, re, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(ROOT, 'index.html')

html = io.open(INDEX, encoding='utf-8').read()

# 抓出所有 js/*.js 的 script 标签（保持顺序）
pattern = re.compile(r'[ \t]*<script src="(js/[^"]+\.js)"></script>\n?')
matches = list(pattern.finditer(html))

if not matches:
    print('未找到任何 js/*.js script 标签'); sys.exit(1)

# ocr.js 不参与打包（按需加载）
bundle_files = []
for m in matches:
    path = m.group(1)
    if path == 'js/ocr.js':
        continue
    bundle_files.append(path)

print('将合并 %d 个文件（跳过 ocr.js）:' % len(bundle_files))
for f in bundle_files:
    print('  ', f)

# 拼接
parts = []
for f in bundle_files:
    p = os.path.join(ROOT, f)
    if not os.path.exists(p):
        print('缺失文件:', f); sys.exit(1)
    code = io.open(p, encoding='utf-8').read()
    parts.append('/* ==== %s ==== */\n%s\n;\n' % (f, code.rstrip()))

bundle = (
    '/* bundle.js —— 由 _build_bundle.py 生成，请勿手工编辑。\n'
    ' * 源文件顺序：' + ' → '.join(x.replace('js/', '') for x in bundle_files) + '\n'
    ' * 重新生成：python _build_bundle.py\n'
    ' */\n'
) + '\n'.join(parts)

out = os.path.join(ROOT, 'js', 'bundle.js')
io.open(out, 'w', encoding='utf-8', newline='\n').write(bundle)

size_kb = len(bundle.encode('utf-8')) / 1024
print('\n生成 js/bundle.js: %.1f KB' % size_kb)

# 改写 index.html：把 17 个标签换成 1 个
first = matches[0]
# 找出所有需要删除的标签（含 ocr.js 之外的全部）
to_remove = [m for m in matches if m.group(1) != 'js/ocr.js']

new_html = html
# 从后往前删，避免偏移错乱
for m in reversed(to_remove):
    new_html = new_html[:m.start()] + new_html[m.end():]

# 在原来第一个标签的位置插入 bundle
# 重新定位：删除后，原来的位置就是 bundle 应该插入的地方
insert_at = first.start()
# 由于我们从后往前删，first.start() 仍然有效（前面的内容没动）
new_html = new_html[:insert_at] + '<script src="js/bundle.js"></script>\n' + new_html[insert_at:]

io.open(INDEX, 'w', encoding='utf-8', newline='').write(new_html)
print('index.html 已改写：%d 个标签 → 1 个' % len(to_remove))
