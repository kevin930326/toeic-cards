// 專案自行撰寫的多益常用片語：補上 ECDICT 沒收錄的，以及原釋義不適合多益情境的
// （例如 sign up 原本只寫「簽約僱用」）。查單字時優先使用；靜態模組，離線也能用。
const TABLE = `
sign up|v.|報名；註冊
sign up for|v.|報名參加；註冊
fill out|v.|填寫（表格）
fill in|v.|填寫；暫代職務
fill in for|v.|暫代（某人的職務）
look forward to|v.|期待
look over|v.|查看；過目
look into|v.|調查；研究
follow up|v.|追蹤；後續處理
follow up on|v.|追蹤（某事的後續）
follow up with|v.|後續聯絡（某人）
set up|v.|設立；安排；架設
set aside|v.|預留；撥出
carry out|v.|執行；實施
call off|v.|取消
put off|v.|延後
go over|v.|仔細查看；複習
hand in|v.|繳交
hand out|v.|分發
turn in|v.|繳交
turn down|v.|拒絕；調低
take over|v.|接管；接手
take on|v.|承擔（工作）；雇用
take off|v.|起飛；請假；脫下
take place|v.|舉行；發生
take part in|v.|參加
take advantage of|v.|利用；善用
take into account|v.|將…納入考量
take effect|v.|生效
go into effect|v.|生效
come up with|v.|想出；提出
run out of|v.|用完；耗盡
run into|v.|偶然遇見；遭遇
run short of|v.|短缺
keep up with|v.|跟上
keep track of|v.|追蹤；記錄
keep in mind|v.|記住；留意
catch up on|v.|補上（落後的進度）
get in touch with|v.|與…聯絡
get along with|v.|與…相處融洽
deal with|v.|處理；應付
cut back on|v.|減少；削減
cut down on|v.|減少
lay off|v.|裁員；解僱
pick up|v.|領取；接送；拿起
drop off|v.|送到；放下（人或物）
check in|v.|報到；辦理入住或登機
check out|v.|結帳；退房；查看
make sure|v.|確認；確保
make up for|v.|彌補
make use of|v.|利用
point out|v.|指出
rely on|v.|依賴
result in|v.|導致
result from|v.|起因於
refer to|v.|參考；指的是
consist of|v.|由…組成
comply with|v.|遵守
account for|v.|說明；佔（比例）
focus on|v.|專注於
phase out|v.|逐步淘汰
narrow down|v.|縮小範圍
wrap up|v.|結束；完成
draw up|v.|草擬（合約、計畫）
sell out|v.|售完
send out|v.|寄出；發送
bring up|v.|提出（話題）
figure out|v.|弄清楚；想出
stand out|v.|突出；顯眼
stop by|v.|順道拜訪
show up|v.|出現；到場
used to|v.|過去經常；以前是
based on|prep.|根據；以…為基礎
located in|adj.|位於
interested in|adj.|對…有興趣
related to|adj.|與…有關
involved in|adj.|參與；涉及
committed to|adj.|致力於
dedicated to|adj.|致力於；專用於
familiar with|adj.|熟悉
eligible for|adj.|有資格獲得
responsible for|adj.|負責
in charge of|prep.|負責；主管
on behalf of|prep.|代表
in accordance with|prep.|依照；符合
in addition to|prep.|除了…之外（還有）
in addition|adv.|此外
in advance|adv.|事先；提前
in advance of|prep.|在…之前
in case of|prep.|萬一發生；如果遇到
in terms of|prep.|就…方面來說
in response to|prep.|回應
in spite of|prep.|儘管
in favor of|prep.|贊成；支持
in light of|prep.|鑑於；考慮到
in order to|prep.|為了
in person|adv.|親自；當面
in stock|adj.|有現貨
out of stock|adj.|缺貨
out of order|adj.|故障
on time|adv.|準時
in time|adv.|及時
on schedule|adv.|按照進度
ahead of schedule|adv.|比預定提早
behind schedule|adv.|進度落後
ahead of|prep.|在…之前；領先
on duty|adj.|值班中
on sale|adj.|特價中；上市販售
for sale|adj.|待售
on site|adv.|在現場
at no extra charge|adv.|不另外收費
free of charge|adv.|免費
at least|adv.|至少
at all times|adv.|隨時；始終
at the latest|adv.|最晚
as well as|conj.|以及；和…一樣
as of|prep.|自…起；截至
as soon as possible|adv.|盡快
as a result|adv.|因此；結果
as a result of|prep.|由於
according to|prep.|根據
due to|prep.|由於；因為
because of|prep.|因為
instead of|prep.|代替；而不是
regardless of|prep.|不論；不管
rather than|conj.|而不是
prior to|prep.|在…之前
up to|prep.|最多；直到；由…決定
up to date|adj.|最新的
such as|prep.|例如
along with|prep.|連同；與…一起
apart from|prep.|除了
next to|prep.|在…旁邊
no later than|adv.|不晚於；最遲
subject to|adj.|受…約束；可能會；須經
under warranty|adj.|在保固期內
under construction|adj.|施工中
until further notice|adv.|直到另行通知
word of mouth|n.|口碑
a variety of|adj.|各種各樣的
a wide range of|adj.|各式各樣的
a number of|adj.|許多；一些
`;

export const PHRASE_ENTRIES = Object.freeze(Object.assign(Object.create(null),
  Object.fromEntries(TABLE.trim().split('\n').map((line) => {
    const [phrase, pos, zh] = line.split('|');
    return [phrase, { s: pos, t: `${pos} ${zh}` }];
  }))));
