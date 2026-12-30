"""The Workshop only shows what is in its catalog, so the catalog has to match the theme folders. If not: workshop/update-catalog.ps1"""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'workshop'
catalog = json.loads((root / 'catalog.json').read_text(encoding='utf-8'))['themes']
themes = {p.parent.name: p for p in root.glob('*/octos.json')}
assert sorted(t['id'] for t in catalog) == sorted(themes), set(themes) ^ {t['id'] for t in catalog}
for t in catalog:
    octos = json.loads(themes[t['id']].read_text(encoding='utf-8-sig'))
    for key in ('name', 'author', 'version', 'category', 'tags', 'description', 'image'):
        assert t[key] == octos[key], (t['id'], key)
    assert {k: (o['label'], o.get('options')) for k, o in t['options'].items()} == {k: (o['label'], o.get('options')) for k, o in octos['options'].items()}, t['id']
    size = sum(f.stat().st_size for f in themes[t['id']].parent.rglob('*') if f.is_file())
    assert abs(size - t['size']) < 20000 + size * .02, (t['id'], 'size', size, t['size'])     # line endings differ between copies
    assert t['added'] <= t['updated']
print('catalog ok,', len(catalog), 'themes')
