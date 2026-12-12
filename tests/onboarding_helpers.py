"""既有功能回歸測試以已略過教學的使用者執行；首次體驗由 test_onboarding.py 驗證。"""
def existing_user(context_or_page):
    context_or_page.add_init_script("if (!localStorage.getItem('toeic-cards:onboarding')) localStorage.setItem('toeic-cards:onboarding', JSON.stringify({version:1,status:'skipped'}));")

    # 原有功能回歸保留「既有使用者已展開各設定」情境；預設收合由 test_accessibility.py 驗證。
    context_or_page.add_init_script("if (!localStorage.getItem('toeic-cards:settingsSections')) localStorage.setItem('toeic-cards:settingsSections', JSON.stringify(Object.fromEntries(['syncPanel','aiPanel','backupPanel','pwaPanel','learningPanel','appearancePanel','speechPanel'].map(k=>[k,true]))));")

    # 背景先備題會自己送 AI 請求，會打亂其他測試的請求計數；預設關掉，由 test_part5_fast.py 專門驗證。
    context_or_page.add_init_script("window.__toeicAiPrefetchOff = true;")


def keep_review_order(context_or_page):
    """今日複習會打亂順序。要靠「下一張是哪張」來驗證別的功能時，固定亂數讓順序和原本一樣
    （打亂本身由 test_review_order.py 驗證）。"""
    context_or_page.add_init_script("Math.random = () => 0.999999;")
