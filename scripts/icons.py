# הסימן: חמש שורות קוד וארבעה רווחים. רמה n = n רווחים מלאים במרקר. הרצה: python3 scripts/icons.py
import glob, os
W = [(1, 14), (1, 11), (3, 11), (3, 9), (1, 13)]  # תחילה ואורך של כל שורה, כמו הזחה בקוד
Y = [1, 4, 7, 10, 13]
def glyph(level, ink, mark, self_=False, changed=None):
    s = ''
    for i in range(level):
        x0, x1 = 1, 15
        bands = [(x, 3) for x in range(x0, x1, 5)] if self_ else [(x0, x1 - x0)]  # סימון עצמי: מרקר מקוטע
        s += ''.join(f'<rect x="{x}" y="{Y[i] + 1}" width="{w}" height="2" fill="{mark}"/>' for x, w in bands)
    s += ''.join(f'<rect x="{x}" y="{y}" width="{w}" height="1" fill="{ink}"/>' for (x, w), y in zip(W, Y))
    if changed: s += f'<rect x="14" y="0" width="2" height="15" fill="{changed}"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" shape-rendering="crispEdges">{s}</svg>\n'
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'media'))
for f in glob.glob('l[0-9]*.svg'): os.remove(f)
for theme, ink, mark, blue in (('light', '#5f5f5f', '#F2BE1A', '#1F6FD0'), ('dark', '#b4b4b4', '#E9BE2E', '#62A8FF')):
    for lv in range(5):
        for self_ in ((False, True) if lv in (1, 2) else (False,)):
            for ch in ((False, True) if lv else (False,)):
                open(f"l{lv}{'-self' if self_ else ''}{'-ch' if ch else ''}-{theme}.svg", 'w').write(glyph(lv, ink, mark, self_, blue if ch else None))
# סרגל הפעילות מציג צללית אחת, ולכן המילוי הוא גוף מלא
rows = ''.join(f'<rect x="{x}" y="{y}" width="{w}" height="1.5"/>' for x, y, w in ((2, 2.5, 20), (2, 7, 15), (5, 11.5, 15), (5, 16, 12), (2, 20.5, 18)))
open('tree.svg', 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">{rows}<rect x="2" y="4" width="20" height="3"/><rect x="2" y="8.5" width="20" height="3" opacity=".45"/></svg>\n')
