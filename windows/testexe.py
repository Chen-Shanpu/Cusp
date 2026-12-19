from pathlib import Path
from playwright.sync_api import sync_playwright
import time,subprocess,os,secrets,ctypes,traceback,sys
from ctypes import wintypes as W
u=ctypes.windll.user32
CB=ctypes.WINFUNCTYPE(W.BOOL,W.HWND,W.LPARAM)
def windows(proc,close=False):
    wins=[]
    def label(w):
        a=ctypes.create_unicode_buffer(1000)
        u.GetWindowTextW(w,a,999)
        return a.value
    @CB
    def collect(w,v):
        if label(w):wins.append(('control',label(w)[:130]))
        return True
    @CB
    def each(w,v):
        pid=W.DWORD()
        u.GetWindowThreadProcessId(w,ctypes.byref(pid))
        if pid.value==proc.pid and u.IsWindowVisible(w):
            wins.append((w,label(w)))
            if close:u.PostMessageW(w,0x10,0,0)
            else:u.EnumChildWindows(w,collect,0)
        return True
    u.EnumWindows(each,0)
    return wins
exefile=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path('Cusp.exe').resolve()
home=Path('qa-'+secrets.token_hex(3)).resolve()
print('Home',home)
home.mkdir()
env=dict(os.environ,CUSP_DESKTOP_HOME=str(home),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=0 --remote-debugging-address=127.0.0.1')
def launch():
    return subprocess.Popen([str(exefile)],cwd=home,env=env,creationflags=subprocess.CREATE_NO_WINDOW)
def attach(sp,proc):
    info=home/'desktop-profile/EBWebView/DevToolsActivePort'
    for i in range(130):
        if proc.poll() is not None: raise Exception('Unexpected exit '+str(proc.returncode))
        ports=list(home.rglob('DevToolsActivePort'))
        if ports:
            info=ports[0]
            try:
                port=int(info.read_text().splitlines()[0])
                b=sp.chromium.connect_over_cdp('http://127.0.0.1:'+str(port),timeout=3000)
                break
            except Exception as e:
                if i%15==0:print('connecting',str(e)[:140])
        if i%20==10:print('Starting',windows(proc)[:6])
        time.sleep(.2)
    else: raise Exception('No webview '+str(windows(proc)))
    for j in range(100):
        pp=[p for c in b.contexts for p in c.pages if p.url.startswith(('http://127.0.0.1:43732/','http://127.0.0.1:43734/'))]
        if pp:
            p=pp[0];p.set_default_timeout(13000)
            p.on('pageerror',lambda e:print('ERROR',e))
            p.on('response',lambda r:print('Compile HTTP',r.status) if r.url.endswith('/api/compile') else None)
            p.wait_for_selector('input[type=password],.cm-content')
            print('WEBVIEW READY',p.title(),p.url)
            return b,p
        if b.contexts and b.contexts[0].pages:b.contexts[0].pages[0].wait_for_timeout(200)
        else:time.sleep(.1)
    raise Exception('Not navigated '+str([p.url for c in b.contexts for p in c.pages]))
def form(p,email,pw):
    p.locator('[name=email]').fill(email)
    p.locator('[name=password]').fill(pw)
    if p.locator('[name=repeat]').count(): p.locator('[name=repeat]').fill(pw)
    p.locator('.accessButton').click()
    p.wait_for_selector('.cm-content',timeout=17000)
def title(p,v):return p.get_by_title(v,exact=True).first
def check_chrome(p,proc):
    h=next(w for w,t in windows(proc) if type(w)==int)
    def read():
        value=W.DWORD()
        hr=ctypes.windll.dwmapi.DwmGetWindowAttribute(W.HWND(h),35,ctypes.byref(value),ctypes.sizeof(value))
        return None if hr else value.value
    verify_color=read() not in (None,0xffffffff)
    for theme,mode in [('pine','light'),('passage','dark'),('clay','dark'),('siping','light')]:
        title(p,'切换主题').click()
        p.locator('.appearancePopup [data-name="'+theme+'"]').click()
        p.wait_for_selector('html[data-theme="'+theme+'"][data-mode="'+mode+'"]')
        p.wait_for_function('''() => {
          const img=document.querySelector('.printFrame')
          return !img || (img.complete && img.naturalWidth>0)
        }''')
        chrome=p.locator('html').get_attribute('data-chrome')
        bgr=int.from_bytes(bytes.fromhex(chrome.removeprefix('#')),'little')
        if verify_color:
            for _ in range(18):
                p.wait_for_timeout(70)
                if read()==bgr:break
            assert read()==bgr,('Desktop caption color did not update',mode,read())
        p.wait_for_timeout(240)
        p.screenshot(path=home/('login-'+theme+'.png'),scale='css')
        print('Desktop theme',theme,chrome)
    print('DWM caption sync ok' if verify_color else 'System does not report a custom DWM caption color')
    p.reload()
    p.wait_for_selector('html[data-theme="siping"] input[name=email]')
def logout(p):
    title(p,'账号菜单').click()
    p.get_by_text('退出登录',exact=True).first.click()
    p.wait_for_selector('.access')
def stop(proc):
    windows(proc,True)
    proc.wait(timeout=15)
    print('Exit',proc.returncode)
    assert proc.returncode==0
    time.sleep(.7)
def export_pdf(p,proc):
    p.on("download", lambda d:print('download',d.suggested_filename))
    session=p.context.browser.new_browser_cdp_session()
    session.send("Browser.setDownloadBehavior",{"behavior":"default"})
    path=home/'desktop-write-test.pdf'
    title(p,'导出').click()
    p.get_by_text('下载 PDF',exact=True).first.click(no_wait_after=True)
    for _ in range(65):
        dlg=next((w for w,label in windows(proc) if label=='导出文件' and type(w)==int),None)
        if dlg:break
        p.wait_for_timeout(160)
    if not dlg:raise ValueError('no save dialog')
    time.sleep(.5)
    edits=[]
    @CB
    def field(w,v):
        a=ctypes.create_unicode_buffer(96);u.GetClassNameW(w,a,95)
        if a.value=='Edit' and u.IsWindowVisible(w):edits.append(w)
        return True
    u.EnumChildWindows(dlg,field,0)
    if len(edits)!=1: raise ValueError('filename fields: '+str(edits))
    u.SendMessageW(edits[0],0x000c,0,ctypes.c_wchar_p(str(path)))
    u.PostMessageW(dlg,0x0111,1,0)
    for _ in range(60):
        if path.exists() and path.stat().st_size>2048:break
        time.sleep(.2)
    assert path.read_bytes().startswith(b'%PDF-')
    print('Native PDF save OK', path.stat().st_size)
with sync_playwright() as s:
    proc=launch()
    p=None
    try:
        b,p=attach(s,proc)
        print('Started',windows(proc)[:3])
        p.wait_for_timeout(350)
        p.screenshot(path=home/'exe-login.png')
        check_chrome(p,proc)
        other=launch();assert other.wait(timeout=8)==0
        print('Single instance ok')
        user='desktop-test@example.org'
        pw=secrets.token_urlsafe(23)
        form(p,user,pw)
        p.wait_for_selector('.pdfPage canvas')
        p.locator('.dot.online').wait_for(timeout=18000)
        print('PDF and Codex ready')
        title(p,'助手工作流').click()
        assert p.locator('button.flowOption').count()==6
        p.locator('button.flowOption.audit').click()
        p.locator('article.assistant').filter(has_text='已扫描').wait_for()
        print('Workflow: local audit passed')
        if os.environ.get('CUSP_TEST_RESEARCH')=='1':
            title(p,'助手工作流').click()
            p.locator('.topic input').fill('arXiv:1706.03762')
            p.locator('button.flowOption.literature').click()
            p.locator('.sourceEntry').first.wait_for(timeout=255000)
            assert 'attention is all you need' in p.locator('.sourceEntry').first.inner_text().lower()
            p.locator('.sourceMark').first.click()
            p.locator('.bibActions button').click()
            p.locator('.sourceTools small').first.wait_for()
            print('Workflow: live arXiv, Codex synthesis, source link and BibTeX import passed')
        title(p,'收起对话').click()
        title(p,'模型设置').click()
        print(p.locator('.providerBox option').all_inner_texts())
        title(p,'关闭').click()
        logout(p);form(p,user,pw)
        title(p,'项目菜单').click();p.get_by_text('新建项目',exact=True).first.click()
        p.get_by_placeholder('输入论文或项目名称').fill('桌面版中文测试')
        p.get_by_text('创建',exact=True).first.click()
        p.get_by_text('桌面版中文测试',exact=True).first.wait_for()
        p.wait_for_selector('.pdfPage canvas',timeout=55000)
        assert '中文' in p.locator('.textLayer').first.text_content()
        print('Chinese compile OK')
        export_pdf(p,proc)
        p.locator('.cm-line').filter(has_text='从这里开始写作').first.click()
        p.keyboard.press('Control+k')
        p.wait_for_selector('textarea:focus',timeout=3000)
        print('Ctrl+K ok')
        p.wait_for_timeout(500)
        p.screenshot(path=home/'exe-editor.png')
        p.locator('.cm-line').filter(has_text='从这里开始写作').first.click()
        p.keyboard.press('End')
        p.keyboard.insert_text('关窗前的修改')
        stop(proc)
        print('Reopening...')
        proc=launch()
        b,p=attach(s,proc)
        if p.locator('input[name=email]').count():form(p,user,pw)
        p.locator('.cm-line').filter(has_text='关窗前的修改').first.wait_for()
        print('Persistence after immediate close OK')
        stop(proc)
        print('PASS')
    except:
        print('Windows',windows(proc)[:8])
        traceback.print_exc()
        if p:
            try:p.screenshot(path=home/'exe-error.png',timeout=2500)
            except:pass
        if proc.poll() is None:
            windows(proc,True)
            try:proc.wait(timeout=3)
            except:proc.terminate()
        raise
