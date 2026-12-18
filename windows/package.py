from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
from hashlib import sha256
root=Path(__file__).resolve().parent
src=root.parent
files = {f.relative_to(src).as_posix():f for d in ['server','sample','public'] for f in (src/d).rglob('*') if f.is_file()}
expected={
    'node.exe':'f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825',
    'Node-LICENSE.txt':'8cc9bb466b19fc7e7cc99d03e9df1132021fda8b01eea2624c58bb372dbef576',
    'Microsoft.Web.WebView2.Core.dll':'88a3b62f45225a811cdb85df6dfd95c2bff9a0e43e3b04f813b125eaca56cc9f',
    'Microsoft.Web.WebView2.WinForms.dll':'29fc954c3fde1749817d158f3dd5ebe9efd3b3ce9708d86092fb1e9f023a1cb0',
    'WebView2Loader.dll':'462b36fd1be6ca9f7563466a89e57c41ef4a4def3e0a84fa885d203aea4a3aaf',
    'WebView2-LICENSE.txt':'0af8f1b807512aae39c2ac1aa4d0cae65cabecb6fd554b8439a5162a0d6eca55',
    'WebView2-NOTICE.txt':'106423785c5b7eba0a8e61d1837f2132e9c828e20ad530f565d981c1df60dd90',
}
files.update({'node.exe':root/'node/node.exe','Node-LICENSE.txt':root/'node/LICENSE','desktop.mjs':root/'desktop.mjs','Cusp.Desktop.dll':root/'Cusp.Desktop.dll','THIRD_PARTY.txt':src/'THIRD_PARTY.txt'})
files['LICENSE']=src/'LICENSE'
files.update({k:root/'webview'/k for k in expected if k not in files})
for name in ['public/app.js','public/app.css','public/index.html','public/worker.js','server/main.mjs']:
    if name not in files:raise RuntimeError('Missing '+name)
with ZipFile(root/'bundle.zip','w',ZIP_DEFLATED,compresslevel=7) as z, (root/'files.sha256').open('w',encoding='utf-8',newline='\n') as manifest:
    for name,source in sorted(files.items()):
        if source.is_symlink() or any(t in name.lower() for t in ['.env','.sqlite','.pem','.key','../','.pwb']):
            raise ValueError('Unexpected package entry: '+name)
        data=source.read_bytes()
        digest=sha256(data).hexdigest()
        if name in expected and digest!=expected[name]:raise ValueError('SHA-256 mismatch: '+name)
        z.writestr(name,data)
        manifest.write(digest+'  '+name+'\n')
with ZipFile(root/'bundle.zip') as z:
    if z.testzip() is not None:raise RuntimeError('Archive verification failed')
    print('Payload verified:',len(files),'files')
