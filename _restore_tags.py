# -*- coding: utf-8 -*-
"""把 index.html 里单个 bundle.js 标签还原成 17 个原始标签，
   以便 _build_bundle.py 能正确重新合并。
"""
import io, os

ROOT = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(ROOT, 'index.html')

FILES = ['js/templates.js', 'js/core.js', 'js/scene3d.js', 'js/engine3d.js',
         'js/engine3d-parts.js', 'js/scene-lab.js', 'js/scene-crystal.js',
         'js/scene-org3d.js', 'js/viz.js', 'js/llm.js', 'js/substance-look.js',
         'js/element-kb.js', 'js/notes.js', 'js/kb.js', 'js/quiz.js',
         'js/flow.js', 'js/organic.js']

html = io.open(INDEX, encoding='utf-8').read()
old = '<script src="js/bundle.js"></script>\n'
assert html.count(old) == 1, 'bundle 标签数量异常'

new = ''.join('<script src="%s"></script>\n' % f for f in FILES)
html = html.replace(old, new)
io.open(INDEX, 'w', encoding='utf-8', newline='').write(html)
print('已还原 %d 个 script 标签' % len(FILES))
