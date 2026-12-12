"""Use an ephemeral test issuer in the in-memory test response only."""
import json
from pathlib import Path
import re
import subprocess

def fixture():
    return json.loads(subprocess.check_output(['node',Path(__file__).with_name('activation-fixture.mjs')]))

def test_copy(asset, keys):
    body=asset.read_bytes()
    pins=re.findall(rb"const publicKey = '([A-Za-z0-9+/=]+)'",body)
    assert len(set(pins))==1
    return body.replace(pins[0], keys['pub'].encode())

def activated_workspace(page, asset):
    keys=fixture()
    page.add_init_script("if (self===top) localStorage.setItem('progen3d.fitlab.activation.v1',"+json.dumps(keys['valid'])+");")
    return test_copy(asset,keys)
