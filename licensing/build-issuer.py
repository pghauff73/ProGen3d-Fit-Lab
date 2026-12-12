"""Produce a public-only, offline issuer utility. Never read or copy a secret."""
import re
import sys
from pathlib import Path
here=Path(__file__).resolve().parent
source=(here.parent/'pixel-field'/'activation.js').read_text()
pin=re.search(r"const publicKey = '([A-Za-z0-9+/=]+)'",source)[1]
template=(here/'issuer.tpl').read_text()
assert template.count('__PUBLIC_SPKI__')==1
with Path(sys.argv[1]).open('x',encoding='utf-8') as output:
    output.write(template.replace('__PUBLIC_SPKI__',pin))
