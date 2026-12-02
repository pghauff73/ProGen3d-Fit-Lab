from pathlib import Path
root=Path(__file__).parent
src=(root/'index.tpl').read_text()
for tag,name in [('BASE','base.css'),('PAPER','paper.css'),('ELECTRO','electro.js'),('PANELS','panels.css'),('ENGINE','engine.js'),('PANELJS','panels.js'),('APP','app.js')]:
    assert src.count('/*'+tag+'*/')==1
    src=src.replace('/*'+tag+'*/',(root/name).read_text())
(root.parent/'ProGen3D_Fit_Lab_Animated.html').write_text(src)
