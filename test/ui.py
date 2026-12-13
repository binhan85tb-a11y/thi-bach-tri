import re, sys, time
from playwright.sync_api import sync_playwright
API='http://localhost:8787'; WEB='http://localhost:8080'
errs=[]
def watch(page, tag):
    page.on('console', lambda m: errs.append(f'[{tag}] console.{m.type}: {m.text}') if m.type in ('error',) else None)
    page.on('pageerror', lambda e: errs.append(f'[{tag}] pageerror: {e}'))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    hc = b.new_context(viewport={'width':1280,'height':800}); host = hc.new_page(); watch(host,'host')
    host.goto(f'{WEB}/host.html?api={API}'); host.wait_for_selector('text=Đề mẫu')
    host.click('text=Đề mẫu'); host.wait_for_selector('text=5 câu')
    host.fill('input[type=number]', '8')
    host.click('summary'); host.wait_for_selector('.pv .katex', timeout=5000)
    host.screenshot(path='/tmp/shots/01-host-setup.png', full_page=True)
    host.click('text=Tạo phòng thi'); host.wait_for_selector('.bigcode')
    code = host.inner_text('.bigcode').strip(); print('code', code)
    host.screenshot(path='/tmp/shots/02-host-lobby-empty.png')
    ctxs=[]; pages=[]
    for i,name in enumerate(['Minh Anh','Bảo Châu','Đức Dũng']):
        c = b.new_context(viewport={'width':390,'height':800}, is_mobile=True, has_touch=True); pg = c.new_page(); watch(pg, f'p{i}')
        pg.goto(f'{WEB}/index.html?c={code}&api={API}'); pg.wait_for_selector('input[placeholder="Họ và tên của em"]')
        pg.fill('input[placeholder="Họ và tên của em"]', name); pg.click('text=Vào phòng'); pg.wait_for_selector('text=Chờ cô bắt đầu')
        pages.append(pg); ctxs.append(c)
    pages[0].screenshot(path='/tmp/shots/03-player-lobby.png')
    host.wait_for_selector('text=Bắt đầu thi (3 em)'); host.screenshot(path='/tmp/shots/04-host-lobby.png')
    host.click('text=Bắt đầu thi')
    correct = [2,[0,2],'0,5',1,'walks']
    for qi in range(5):
        for pg in pages: pg.wait_for_selector(f'text=Câu {qi+1}/5', timeout=8000)
        if qi==0:
            host.screenshot(path='/tmp/shots/05-host-question.png'); pages[0].screenshot(path='/tmp/shots/06-player-question.png')
            assert pages[0].locator('.katex').count()>0, 'no katex on player'
        for k,pg in enumerate(pages):
            if k==2 and qi in (0,2): continue   # em thứ 3 bỏ trống câu 1 và 3
            ans = correct[qi] if k==0 else (0 if qi in (0,3) else ([1] if qi==1 else 'sai'))
            if isinstance(ans,int): pg.locator('.opt').nth(ans).click()
            elif isinstance(ans,list):
                for a in ans: pg.locator('.opt').nth(a).click()
                pg.click('text=Gửi đáp án')
            else:
                pg.fill('#fillin', ans); pg.click('text=Gửi đáp án')
        host.wait_for_selector(f'text=Câu {qi+1}/5: kết quả', timeout=15000)
        if qi in (0,2):
            host.screenshot(path=f'/tmp/shots/07-host-reveal-q{qi+1}.png'); pages[0].screenshot(path=f'/tmp/shots/08-player-reveal-q{qi+1}.png'); pages[1].screenshot(path=f'/tmp/shots/09-player-wrong-q{qi+1}.png')
        host.keyboard.press('Space') if qi<4 else host.click('text=Kết thúc và xem kết quả')
    host.wait_for_selector('text=Kết quả cuối cùng'); host.screenshot(path='/tmp/shots/10-host-end.png', full_page=True)
    pages[0].wait_for_selector('text=Hoàn thành'); pages[0].screenshot(path='/tmp/shots/11-player-end.png')
    pages[0].click('text=Xem lại bài làm'); pages[0].wait_for_selector('text=Xem lại bài làm và lời giải', state='detached', timeout=5000)
    pages[0].screenshot(path='/tmp/shots/12-player-review.png', full_page=True)
    with host.expect_download() as d: host.click('text=Tải kết quả')
    path = d.value.path(); print(open(path,encoding='utf-8-sig').read())
    # nối lại: tải lại trang người chơi 1
    pages[0].goto(f'{WEB}/index.html?api={API}'); pages[0].wait_for_selector('text=Hoàn thành', timeout=8000); print('reconnect ok')
    b.close()
print('ERRORS:', errs if errs else 'none')
