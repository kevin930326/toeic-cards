import {flushWords,getWords,damagedWords,discardDamagedWords} from './store.js';
import {unpackText} from './word-codec.js';
import {confirmAction} from './ui.js';
import {pendingProfileWrites,retryProfileWrites,profileIsCurrent} from './profile-storage.js';
import {currentData} from './restore-data.js';
import {buildBackup,backupFileName} from './backup.js';
function download(text,name) {
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
// 字卡資料讀不出來：說明救回多少，原文可以下載，處理完再由使用者刪除
function showDamagedNotice() {
  if(!damagedWords())return;
  const notice=document.createElement('aside');notice.className='storage-notice pwa-note';notice.id='damagedNotice';notice.setAttribute('role','alert');
  notice.innerHTML=`<strong>有些字卡資料損壞，讀不出來</strong><p>目前保留了能讀到的 ${getWords().length} 個字。有登入的話，同步時會從雲端補回；沒有登入可以到「設定」匯入以前的備份，選「合併」。原始資料另外留了一份，可以先下載保存。</p><div class="backup-actions"><button class="btn btn-primary" type="button" id="downloadDamaged">下載原始資料</button><a class="btn btn-outline" href="#/settings">前往設定</a><button class="btn btn-ghost" type="button" id="discardDamaged">已處理好，刪除原始資料</button></div>`;
  document.querySelector('main').before(notice);
  notice.querySelector('#downloadDamaged').addEventListener('click',()=>download(unpackText(damagedWords()),'toeic-cards-damaged-words.txt'));
  notice.querySelector('#discardDamaged').addEventListener('click',()=>{
    if(!confirmAction('確定要刪除損壞的原始資料嗎？刪除後就不能再下載。目前的字卡不受影響。'))return;
    discardDamagedWords();notice.remove();
  });
}
export function initStorageNotice() {
  showDamagedNotice();
  const notice=document.createElement('aside');notice.className='storage-notice pwa-note';notice.hidden=true;notice.setAttribute('role','alert');
  notice.innerHTML='<strong>部分修改尚未儲存</strong><p>瀏覽器空間不足或封鎖儲存。請先匯出備份；釋放空間後可重試。關閉這個頁面可能失去尚未存好的修改。</p><div class="backup-actions"><button class="btn btn-outline" type="button" id="retryStorage">重試儲存</button><button class="btn btn-primary" type="button" id="exportUnsaved">先匯出目前資料</button></div>';
  document.querySelector('main').before(notice);
  window.addEventListener('toeic:save-error',()=>{notice.hidden=false;});
  window.addEventListener('toeic:profile-blocked',()=>{
    notice.hidden=false;notice.querySelector('strong').textContent='帳號已切換，舊頁面有尚未儲存的修改';
    document.querySelector('main').hidden=true;document.querySelector('header').inert=true;
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
  });
  notice.querySelector('#retryStorage').addEventListener('click',()=>{
    try {if(retryProfileWrites(flushWords)){if(!profileIsCurrent())location.reload();else {notice.hidden=true;window.dispatchEvent(new Event('toeic:storage-recovered'));}}}catch {notice.hidden=false;}
  });
  notice.querySelector('#exportUnsaved').addEventListener('click',()=>{
    const data=buildBackup(currentData());
    download(JSON.stringify(data,null,1),backupFileName());
  });
  window.addEventListener('beforeunload',e=>{if(!flushWords()||pendingProfileWrites()){e.preventDefault();e.returnValue='';}});
}
