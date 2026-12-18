// Business Flow View SVG previews (based on compat/fixtures/BFV-001.svg)
const BFV_SVG = {
  ja: {
    collapsed: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 979 970" font-family="'Noto Sans JP','Hiragino Kaku Gothic ProN','Yu Gothic',sans-serif" font-size="14" fill="#172e48">
  <defs><marker id="bf-arrow-jc" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path fill="context-stroke" d="M0 0L7 3.5L0 7Z"/></marker></defs>
  <g data-lane="L0" transform="translate(0 0)"><rect width="320" height="970" stroke="#c8dae6" fill="white"/><rect width="320" height="42" fill="#daeaf5"/><text x="160" y="26" text-anchor="middle" fill="#172e48" font-weight="bold">担当レーン A</text></g>
  <g data-lane="L2" transform="translate(320 0)"><rect width="320" height="970" stroke="#c8dae6" fill="white"/><rect width="320" height="42" fill="#daeaf5"/><text x="160" y="26" text-anchor="middle" fill="#172e48" font-weight="bold">担当レーン B</text></g>
  <g data-lane="L1" transform="translate(658 0)"><rect width="320" height="970" stroke="#c8dae6" fill="#eaf7f5"/><rect width="320" height="42" fill="#14695f"/><text x="160" y="26" text-anchor="middle" fill="white" font-weight="bold">システム</text></g>
  <g data-edge="WT2"><polyline points="270,276 708,276" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-jc)"/><text x="489" y="270" text-anchor="middle" font-size="11">書込</text></g>
  <g data-edge="RS"><polyline points="818,326 818,354 534,354 534,372" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-jc)"/><text x="676" y="348" text-anchor="middle" font-size="11">読込</text></g>
  <g data-edge="WS"><polyline points="590,422 818,422 818,518" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-jc)"/><text x="704" y="416" text-anchor="middle" font-size="11">書込</text></g>
  <g data-edge="RT3"><polyline points="708,550 590,550" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-jc)"/><text x="649" y="544" text-anchor="middle" font-size="11">読込</text></g>
  <g data-edge="WT5"><polyline points="590,586 708,586" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-jc)"/><text x="649" y="580" text-anchor="middle" font-size="11">書込</text></g>
  <g data-edge="F0"><polyline points="160,180 160,226" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-jc)"/></g>
  <g data-edge="F2"><polyline points="160,326 160,344 480,344 480,372" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-jc)"/></g>
  <g data-edge="F3"><polyline points="480,472 480,518" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-jc)"/></g>
  <g data-edge="F6"><polyline points="480,618 480,664" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-jc)"/></g>
  <g data-edge="F7"><polyline points="480,764 480,810" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-jc)"/></g>
  <g data-node="Start" transform="translate(50 80)"><rect width="220" height="100" rx="50" stroke="#007568" fill="#eefaf7"/><text x="110" y="36" text-anchor="middle" font-size="12">開始イベント</text><text x="110" y="59" text-anchor="middle" font-weight="bold">開始</text></g>
  <g data-node="T1" transform="translate(50 226)"><rect width="220" height="100" rx="10" stroke="#628bb2" fill="white" stroke-width="2"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#007568">集約グループ・2手順</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 1 – タスク 2</text><rect x="99" y="74" width="22" height="22" rx="4" fill="white" stroke="#628bb2"/><text x="110" y="90" text-anchor="middle">+</text></g>
  <g data-node="S" transform="translate(370 372)"><rect width="220" height="100" rx="10" stroke="#007568" fill="white"/><text x="110" y="36" text-anchor="middle" font-size="12">⚙ 自動処理タスク</text><text x="110" y="59" text-anchor="middle" font-weight="bold">自動連携 1</text></g>
  <g data-node="T3" transform="translate(370 518)"><rect width="220" height="100" rx="10" stroke="#628bb2" fill="white" stroke-width="2"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#007568">集約グループ・3手順</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 3 – 4 – 5</text><rect x="99" y="74" width="22" height="22" rx="4" fill="white" stroke="#628bb2"/><text x="110" y="90" text-anchor="middle">+</text></g>
  <g data-node="T6" transform="translate(370 664)"><rect width="220" height="100" rx="10" stroke="#628bb2" fill="white"/><text x="110" y="36" text-anchor="middle" font-size="12">タスク・共有</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 6</text></g>
  <g data-node="End" transform="translate(370 810)"><rect width="220" height="100" rx="50" stroke="#007568" fill="#eefaf7"/><text x="110" y="36" text-anchor="middle" font-size="12">終了イベント</text><text x="110" y="59" text-anchor="middle" font-weight="bold">終了</text></g>
  <g data-node="A" transform="translate(708 226)"><path fill="#d8f5ef" stroke="#008577" d="M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10"/><text x="110" y="36" text-anchor="middle" font-size="12">データストア</text><text x="110" y="59" text-anchor="middle" font-weight="bold">データストア A</text></g>
  <g data-node="B" transform="translate(708 518)"><path fill="#d8f5ef" stroke="#008577" d="M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10"/><text x="110" y="36" text-anchor="middle" font-size="12">データストア</text><text x="110" y="59" text-anchor="middle" font-weight="bold">データストア B</text></g>
</svg>`,
    expanded: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 979 1390" font-family="'Noto Sans JP','Hiragino Kaku Gothic ProN','Yu Gothic',sans-serif" font-size="14" fill="#172e48">
  <defs><marker id="bf-arrow-je" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path fill="context-stroke" d="M0 0L7 3.5L0 7Z"/></marker></defs>
  <g data-lane="L0" transform="translate(0 0)"><rect width="320" height="1390" stroke="#c8dae6" fill="white"/><rect width="320" height="42" fill="#daeaf5"/><text x="160" y="26" text-anchor="middle" fill="#172e48" font-weight="bold">担当レーン A</text></g>
  <g data-lane="L2" transform="translate(320 0)"><rect width="320" height="1390" stroke="#c8dae6" fill="white"/><rect width="320" height="42" fill="#daeaf5"/><text x="160" y="26" text-anchor="middle" fill="#172e48" font-weight="bold">担当レーン B</text></g>
  <g data-lane="L1" transform="translate(658 0)"><rect width="320" height="1390" stroke="#c8dae6" fill="#eaf7f5"/><rect width="320" height="42" fill="#14695f"/><text x="160" y="26" text-anchor="middle" fill="white" font-weight="bold">システム</text></g>
  <g><polyline points="270,422 708,422" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-je)"/><text x="489" y="416" text-anchor="middle" font-size="11">書込</text></g>
  <g><polyline points="818,472 818,500 534,500 534,518" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-je)"/><text x="676" y="494" text-anchor="middle" font-size="11">読込</text></g>
  <g><polyline points="590,568 818,568 818,664" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-je)"/><text x="704" y="562" text-anchor="middle" font-size="11">書込</text></g>
  <g><polyline points="708,714 590,714" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-je)"/><text x="649" y="708" text-anchor="middle" font-size="11">読込</text></g>
  <g><polyline points="590,1006 818,1006 818,764" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-je)"/><text x="704" y="1000" text-anchor="middle" font-size="11">書込</text></g>
  <g><polyline points="160,180 160,226" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-je)"/></g>
  <g><polyline points="160,326 160,372" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-je)"/></g>
  <g><polyline points="160,472 160,490 480,490 480,518" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-je)"/></g>
  <g><polyline points="480,618 480,664" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-je)"/></g>
  <g><polyline points="480,764 480,810" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-je)"/></g>
  <g><polyline points="480,910 480,956" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-je)"/></g>
  <g><polyline points="480,1056 480,1102" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-je)"/></g>
  <g><polyline points="480,1202 480,1248" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-je)"/></g>
  <g transform="translate(50 80)"><rect width="220" height="100" rx="50" stroke="#007568" fill="#eefaf7"/><text x="110" y="36" text-anchor="middle" font-size="12">開始イベント</text><text x="110" y="59" text-anchor="middle" font-weight="bold">開始</text></g>
  <g transform="translate(50 226)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">展開済・タスク</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 1</text></g>
  <g transform="translate(50 372)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">展開済・タスク</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 2</text></g>
  <g transform="translate(370 518)"><rect width="220" height="100" rx="10" stroke="#007568" fill="white"/><text x="110" y="36" text-anchor="middle" font-size="12">⚙ 自動処理タスク</text><text x="110" y="59" text-anchor="middle" font-weight="bold">自動連携 1</text></g>
  <g transform="translate(370 664)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">展開済・タスク</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 3</text></g>
  <g transform="translate(370 810)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">展開済・タスク</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 4</text></g>
  <g transform="translate(370 956)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">展開済・タスク</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 5</text></g>
  <g transform="translate(370 1102)"><rect width="220" height="100" rx="10" stroke="#628bb2" fill="white"/><text x="110" y="36" text-anchor="middle" font-size="12">タスク・共有</text><text x="110" y="59" text-anchor="middle" font-weight="bold">タスク 6</text></g>
  <g transform="translate(370 1248)"><rect width="220" height="100" rx="50" stroke="#007568" fill="#eefaf7"/><text x="110" y="36" text-anchor="middle" font-size="12">終了イベント</text><text x="110" y="59" text-anchor="middle" font-weight="bold">終了</text></g>
  <g transform="translate(708 372)"><path fill="#d8f5ef" stroke="#008577" d="M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10"/><text x="110" y="36" text-anchor="middle" font-size="12">データストア</text><text x="110" y="59" text-anchor="middle" font-weight="bold">データストア A</text></g>
  <g transform="translate(708 664)"><path fill="#d8f5ef" stroke="#008577" d="M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10"/><text x="110" y="36" text-anchor="middle" font-size="12">データストア</text><text x="110" y="59" text-anchor="middle" font-weight="bold">データストア B</text></g>
</svg>`,
  },
  en: {
    collapsed: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 979 970" font-family="sans-serif" font-size="14" fill="#172e48">
  <defs><marker id="bf-arrow-ec" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path fill="context-stroke" d="M0 0L7 3.5L0 7Z"/></marker></defs>
  <g data-lane="L0" transform="translate(0 0)"><rect width="320" height="970" stroke="#c8dae6" fill="white"/><rect width="320" height="42" fill="#daeaf5"/><text x="160" y="26" text-anchor="middle" fill="#172e48" font-weight="bold">Lane A</text></g>
  <g data-lane="L2" transform="translate(320 0)"><rect width="320" height="970" stroke="#c8dae6" fill="white"/><rect width="320" height="42" fill="#daeaf5"/><text x="160" y="26" text-anchor="middle" fill="#172e48" font-weight="bold">Lane B</text></g>
  <g data-lane="L1" transform="translate(658 0)"><rect width="320" height="970" stroke="#c8dae6" fill="#eaf7f5"/><rect width="320" height="42" fill="#14695f"/><text x="160" y="26" text-anchor="middle" fill="white" font-weight="bold">System</text></g>
  <g data-edge="WT2"><polyline points="270,276 708,276" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ec)"/><text x="489" y="271" text-anchor="middle" font-size="11">Write</text></g>
  <g data-edge="RS"><polyline points="818,326 818,354 534,354 534,372" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ec)"/><text x="676" y="349" text-anchor="middle" font-size="11">Read</text></g>
  <g data-edge="WS"><polyline points="590,422 818,422 818,518" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ec)"/><text x="704" y="417" text-anchor="middle" font-size="11">Write</text></g>
  <g data-edge="RT3"><polyline points="708,550 590,550" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ec)"/><text x="649" y="545" text-anchor="middle" font-size="11">Read</text></g>
  <g data-edge="WT5"><polyline points="590,586 708,586" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ec)"/><text x="649" y="581" text-anchor="middle" font-size="11">Write</text></g>
  <g data-edge="F0"><polyline points="160,180 160,226" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ec)"/></g>
  <g data-edge="F2"><polyline points="160,326 160,344 480,344 480,372" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ec)"/></g>
  <g data-edge="F3"><polyline points="480,472 480,518" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ec)"/></g>
  <g data-edge="F6"><polyline points="480,618 480,664" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ec)"/></g>
  <g data-edge="F7"><polyline points="480,764 480,810" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ec)"/></g>
  <g data-node="Start" transform="translate(50 80)"><rect width="220" height="100" rx="50" stroke="#007568" fill="#eefaf7"/><text x="110" y="36" text-anchor="middle" font-size="12">Start Event</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Start</text></g>
  <g data-node="T1" transform="translate(50 226)"><rect width="220" height="100" rx="10" stroke="#628bb2" fill="white" stroke-width="2"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#007568">Subprocess · 2 steps</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 1 – Task 2</text><rect x="99" y="74" width="22" height="22" rx="4" fill="white" stroke="#628bb2"/><text x="110" y="90" text-anchor="middle">+</text></g>
  <g data-node="S" transform="translate(370 372)"><rect width="220" height="100" rx="10" stroke="#007568" fill="white"/><text x="110" y="36" text-anchor="middle" font-size="12">⚙ Service Task</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Service Task 1</text></g>
  <g data-node="T3" transform="translate(370 518)"><rect width="220" height="100" rx="10" stroke="#628bb2" fill="white" stroke-width="2"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#007568">Subprocess · 3 steps</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 3 – Task 4 – Task 5</text><rect x="99" y="74" width="22" height="22" rx="4" fill="white" stroke="#628bb2"/><text x="110" y="90" text-anchor="middle">+</text></g>
  <g data-node="T6" transform="translate(370 664)"><rect width="220" height="100" rx="10" stroke="#628bb2" fill="white"/><text x="110" y="36" text-anchor="middle" font-size="12">Task · Share</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 6</text></g>
  <g data-node="End" transform="translate(370 810)"><rect width="220" height="100" rx="50" stroke="#007568" fill="#eefaf7"/><text x="110" y="36" text-anchor="middle" font-size="12">End Event</text><text x="110" y="59" text-anchor="middle" font-weight="bold">End</text></g>
  <g data-node="A" transform="translate(708 226)"><path fill="#d8f5ef" stroke="#008577" d="M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10"/><text x="110" y="36" text-anchor="middle" font-size="12">Data Store</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Data Store A</text></g>
  <g data-node="B" transform="translate(708 518)"><path fill="#d8f5ef" stroke="#008577" d="M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10"/><text x="110" y="36" text-anchor="middle" font-size="12">Data Store</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Data Store B</text></g>
</svg>`,
    expanded: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 979 1390" font-family="sans-serif" font-size="14" fill="#172e48">
  <defs><marker id="bf-arrow-ee" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path fill="context-stroke" d="M0 0L7 3.5L0 7Z"/></marker></defs>
  <g data-lane="L0" transform="translate(0 0)"><rect width="320" height="1390" stroke="#c8dae6" fill="white"/><rect width="320" height="42" fill="#daeaf5"/><text x="160" y="26" text-anchor="middle" fill="#172e48" font-weight="bold">Lane A</text></g>
  <g data-lane="L2" transform="translate(320 0)"><rect width="320" height="1390" stroke="#c8dae6" fill="white"/><rect width="320" height="42" fill="#daeaf5"/><text x="160" y="26" text-anchor="middle" fill="#172e48" font-weight="bold">Lane B</text></g>
  <g data-lane="L1" transform="translate(658 0)"><rect width="320" height="1390" stroke="#c8dae6" fill="#eaf7f5"/><rect width="320" height="42" fill="#14695f"/><text x="160" y="26" text-anchor="middle" fill="white" font-weight="bold">System</text></g>
  <g><polyline points="270,422 708,422" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ee)"/><text x="489" y="417" text-anchor="middle" font-size="11">Write</text></g>
  <g><polyline points="818,472 818,500 534,500 534,518" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ee)"/><text x="676" y="495" text-anchor="middle" font-size="11">Read</text></g>
  <g><polyline points="590,568 818,568 818,664" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ee)"/><text x="704" y="563" text-anchor="middle" font-size="11">Write</text></g>
  <g><polyline points="708,714 590,714" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ee)"/><text x="649" y="709" text-anchor="middle" font-size="11">Read</text></g>
  <g><polyline points="590,1006 818,1006 818,764" fill="none" stroke="#55728d" stroke-width="1.8" stroke-dasharray="4 4" marker-end="url(#bf-arrow-ee)"/><text x="704" y="1000" text-anchor="middle" font-size="11">Write</text></g>
  <g><polyline points="160,180 160,226" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ee)"/></g>
  <g><polyline points="160,326 160,372" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ee)"/></g>
  <g><polyline points="160,472 160,490 480,490 480,518" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ee)"/></g>
  <g><polyline points="480,618 480,664" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ee)"/></g>
  <g><polyline points="480,764 480,810" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ee)"/></g>
  <g><polyline points="480,910 480,956" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ee)"/></g>
  <g><polyline points="480,1056 480,1102" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ee)"/></g>
  <g><polyline points="480,1202 480,1248" fill="none" stroke="#55728d" stroke-width="1.8" marker-end="url(#bf-arrow-ee)"/></g>
  <g transform="translate(50 80)"><rect width="220" height="100" rx="50" stroke="#007568" fill="#eefaf7"/><text x="110" y="36" text-anchor="middle" font-size="12">Start Event</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Start</text></g>
  <g transform="translate(50 226)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">Expanded · Task</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 1</text></g>
  <g transform="translate(50 372)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">Expanded · Task</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 2</text></g>
  <g transform="translate(370 518)"><rect width="220" height="100" rx="10" stroke="#007568" fill="white"/><text x="110" y="36" text-anchor="middle" font-size="12">⚙ Service Task</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Service Task 1</text></g>
  <g transform="translate(370 664)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">Expanded · Task</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 3</text></g>
  <g transform="translate(370 810)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">Expanded · Task</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 4</text></g>
  <g transform="translate(370 956)"><rect width="220" height="100" rx="10" stroke="#d56300" fill="#fffaf5" stroke-width="1.8"/><text x="110" y="36" text-anchor="middle" font-size="12" fill="#d56300">Expanded · Task</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 5</text></g>
  <g transform="translate(370 1102)"><rect width="220" height="100" rx="10" stroke="#628bb2" fill="white"/><text x="110" y="36" text-anchor="middle" font-size="12">Task · Share</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Task 6</text></g>
  <g transform="translate(370 1248)"><rect width="220" height="100" rx="50" stroke="#007568" fill="#eefaf7"/><text x="110" y="36" text-anchor="middle" font-size="12">End Event</text><text x="110" y="59" text-anchor="middle" font-weight="bold">End</text></g>
  <g transform="translate(708 372)"><path fill="#d8f5ef" stroke="#008577" d="M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10"/><text x="110" y="36" text-anchor="middle" font-size="12">Data Store</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Data Store A</text></g>
  <g transform="translate(708 664)"><path fill="#d8f5ef" stroke="#008577" d="M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10"/><text x="110" y="36" text-anchor="middle" font-size="12">Data Store</text><text x="110" y="59" text-anchor="middle" font-weight="bold">Data Store B</text></g>
</svg>`,
  },
};

const ARCH_SVG = {
  ja: `<svg viewBox="0 0 460 280" width="100%" height="auto" role="img" aria-label="Pure MoonBit コアからネイティブ CLI、JS ESM、Wasm-GC、ブラウザ Workbench へ展開">
  <defs>
    <marker id="arch-arr-j" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
      <path d="M0 0L7 3.5L0 7Z" fill="#628bb2"/>
    </marker>
  </defs>
  <rect x="24" y="20" width="412" height="92" rx="14" fill="#172e48"/>
  <text x="230" y="50" text-anchor="middle" fill="#eefaf7" font-weight="700" font-size="15">Pure MoonBit コア (f4ah6o/bpmn)</text>
  <text x="230" y="74" text-anchor="middle" fill="#9ec5e6" font-size="11.5">XML パース・意味検証・4方向自動配置・ヘッドレス編集</text>
  <text x="230" y="94" text-anchor="middle" fill="#7ce2d4" font-size="11.5">業務フロービュー・差分比較・シミュレーション・日本語 SVG</text>
  <path d="M78 112 V154" stroke="#628bb2" stroke-width="2" marker-end="url(#arch-arr-j)"/>
  <path d="M180 112 V154" stroke="#628bb2" stroke-width="2" marker-end="url(#arch-arr-j)"/>
  <path d="M280 112 V154" stroke="#628bb2" stroke-width="2" marker-end="url(#arch-arr-j)"/>
  <path d="M382 112 V154" stroke="#628bb2" stroke-width="2" marker-end="url(#arch-arr-j)"/>
  <g transform="translate(24 162)">
    <rect width="96" height="94" rx="10" fill="#ffffff" stroke="#c8dae6" stroke-width="1.5"/>
    <text x="48" y="34" text-anchor="middle" fill="#172e48" font-weight="700" font-size="12">ネイティブ CLI</text>
    <text x="48" y="56" text-anchor="middle" fill="#55728d" font-size="10.5">moon binstall</text>
    <text x="48" y="74" text-anchor="middle" fill="#007568" font-size="10.5">CI・ローカル</text>
  </g>
  <g transform="translate(130 162)">
    <rect width="96" height="94" rx="10" fill="#ffffff" stroke="#c8dae6" stroke-width="1.5"/>
    <text x="48" y="34" text-anchor="middle" fill="#172e48" font-weight="700" font-size="12.5">JS ESM</text>
    <text x="48" y="56" text-anchor="middle" fill="#55728d" font-size="10.5">@f12o/bpmn</text>
    <text x="48" y="74" text-anchor="middle" fill="#007568" font-size="10.5">Node・Web</text>
  </g>
  <g transform="translate(234 162)">
    <rect width="96" height="94" rx="10" fill="#ffffff" stroke="#c8dae6" stroke-width="1.5"/>
    <text x="48" y="34" text-anchor="middle" fill="#172e48" font-weight="700" font-size="12.5">Wasm-GC</text>
    <text x="48" y="56" text-anchor="middle" fill="#55728d" font-size="10.5">core.wasm</text>
    <text x="48" y="74" text-anchor="middle" fill="#007568" font-size="10.5">隔離実行</text>
  </g>
  <g transform="translate(340 162)">
    <rect width="96" height="94" rx="10" fill="#eefaf7" stroke="#007568" stroke-width="1.8"/>
    <text x="48" y="34" text-anchor="middle" fill="#14695f" font-weight="700" font-size="12">Workbench</text>
    <text x="48" y="56" text-anchor="middle" fill="#172e48" font-size="10.5">編集・閲覧・比較</text>
    <text x="48" y="74" text-anchor="middle" fill="#d56300" font-weight="600" font-size="10.5">./workbench/</text>
  </g>
</svg>`,
  en: `<svg viewBox="0 0 460 280" width="100%" height="auto" role="img" aria-label="Pure MoonBit Core compiles to Native CLI, JS ESM, Wasm-GC, and Browser Workbench">
  <defs>
    <marker id="arch-arr-e" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
      <path d="M0 0L7 3.5L0 7Z" fill="#628bb2"/>
    </marker>
  </defs>
  <rect x="24" y="20" width="412" height="92" rx="14" fill="#172e48"/>
  <text x="230" y="50" text-anchor="middle" fill="#eefaf7" font-weight="700" font-size="15">Pure MoonBit Core (f4ah6o/bpmn)</text>
  <text x="230" y="74" text-anchor="middle" fill="#9ec5e6" font-size="12">Moddle XML · Semantic Lint · 4-Dir Layout · Headless Editor</text>
  <text x="230" y="94" text-anchor="middle" fill="#7ce2d4" font-size="12">Business Flow View · Diff · Token Simulation · Unicode 17 SVG</text>
  <path d="M78 112 V154" stroke="#628bb2" stroke-width="2" marker-end="url(#arch-arr-e)"/>
  <path d="M180 112 V154" stroke="#628bb2" stroke-width="2" marker-end="url(#arch-arr-e)"/>
  <path d="M280 112 V154" stroke="#628bb2" stroke-width="2" marker-end="url(#arch-arr-e)"/>
  <path d="M382 112 V154" stroke="#628bb2" stroke-width="2" marker-end="url(#arch-arr-e)"/>
  <g transform="translate(24 162)">
    <rect width="96" height="94" rx="10" fill="#ffffff" stroke="#c8dae6" stroke-width="1.5"/>
    <text x="48" y="34" text-anchor="middle" fill="#172e48" font-weight="700" font-size="13">Native CLI</text>
    <text x="48" y="56" text-anchor="middle" fill="#55728d" font-size="11">moon binstall</text>
    <text x="48" y="74" text-anchor="middle" fill="#007568" font-size="10.5">CI / Local</text>
  </g>
  <g transform="translate(130 162)">
    <rect width="96" height="94" rx="10" fill="#ffffff" stroke="#c8dae6" stroke-width="1.5"/>
    <text x="48" y="34" text-anchor="middle" fill="#172e48" font-weight="700" font-size="13">JS ESM</text>
    <text x="48" y="56" text-anchor="middle" fill="#55728d" font-size="11">@f12o/bpmn</text>
    <text x="48" y="74" text-anchor="middle" fill="#007568" font-size="10.5">Node / Web</text>
  </g>
  <g transform="translate(234 162)">
    <rect width="96" height="94" rx="10" fill="#ffffff" stroke="#c8dae6" stroke-width="1.5"/>
    <text x="48" y="34" text-anchor="middle" fill="#172e48" font-weight="700" font-size="13">Wasm-GC</text>
    <text x="48" y="56" text-anchor="middle" fill="#55728d" font-size="11">core.wasm</text>
    <text x="48" y="74" text-anchor="middle" fill="#007568" font-size="10.5">Sandboxed</text>
  </g>
  <g transform="translate(340 162)">
    <rect width="96" height="94" rx="10" fill="#eefaf7" stroke="#007568" stroke-width="1.8"/>
    <text x="48" y="34" text-anchor="middle" fill="#14695f" font-weight="700" font-size="13">Workbench</text>
    <text x="48" y="56" text-anchor="middle" fill="#172e48" font-size="11">Modeler/View</text>
    <text x="48" y="74" text-anchor="middle" fill="#d56300" font-weight="600" font-size="10.5">./workbench/</text>
  </g>
</svg>`,
};

// Expression evaluation demo presets
const EXPR_PRESETS = {
  high: {
    rows: [
      { flowJa: '役員決裁フロー', flowEn: 'Flow_Executive', expr: '$amount > 10000', lang: 'XPath 1.0', status: 'true', textJa: 'true（一致）', textEn: 'true' },
      { flowJa: 'VIP 優先フロー', flowEn: 'Flow_FastTrack', expr: '= vip and amount >= 5000', lang: 'FEEL', status: 'true', textJa: 'true（一致）', textEn: 'true' },
      { flowJa: '通常承認フロー', flowEn: 'Flow_Standard', expr: '${amount <= 5000}', lang: 'UEL / JUEL', status: 'false', textJa: 'false（不一致）', textEn: 'false' },
    ],
    warn: true,
    ja: '排他ゲートウェイ診断: 2 本の条件が同時に true（重複マッチを検出）。エンジン依存の順序選択をせず警告として報告します。',
    en: 'Exclusive Gateway diagnostic: 2 conditions matched simultaneously (overlap detected). Reported without picking an engine-specific order.',
  },
  mid: {
    rows: [
      { flowJa: '役員決裁フロー', flowEn: 'Flow_Executive', expr: '$amount > 10000', lang: 'XPath 1.0', status: 'false', textJa: 'false（不一致）', textEn: 'false' },
      { flowJa: 'VIP 優先フロー', flowEn: 'Flow_FastTrack', expr: '= vip and amount >= 5000', lang: 'FEEL', status: 'false', textJa: 'false（不一致）', textEn: 'false' },
      { flowJa: '通常承認フロー', flowEn: 'Flow_Standard', expr: '${amount <= 5000}', lang: 'UEL / JUEL', status: 'true', textJa: 'true（一致）', textEn: 'true' },
    ],
    warn: false,
    ja: '排他ゲートウェイ診断: 通常承認フローのみが一意にマッチしました（トークン状態は変更されません）。',
    en: 'Exclusive Gateway diagnostic: Flow_Standard matched uniquely (no token is advanced).',
  },
  missing: {
    rows: [
      { flowJa: '役員決裁フロー', flowEn: 'Flow_Executive', expr: '$amount > 10000', lang: 'XPath 1.0', status: 'unresolved', textJa: '未解決', textEn: 'unresolved' },
      { flowJa: 'VIP 優先フロー', flowEn: 'Flow_FastTrack', expr: '= vip and amount >= 5000', lang: 'FEEL', status: 'unresolved', textJa: '未解決', textEn: 'unresolved' },
      { flowJa: '通常承認フロー', flowEn: 'Flow_Standard', expr: '${amount <= 5000}', lang: 'UEL / JUEL', status: 'unresolved', textJa: '未解決', textEn: 'unresolved' },
    ],
    warn: true,
    ja: '排他ゲートウェイ診断: 未解決の条件があるためデフォルトフローへのフォールバックを抑止しました。',
    en: 'Exclusive Gateway diagnostic: Unresolved conditions prevent automatic default-flow selection.',
  },
};

// English translations (Japanese is default in HTML)
const I18N_EN = {
  'brand.tag': 'Pure MoonBit',
  'nav.bfv': 'Business Flow View',
  'nav.new': "What's New",
  'nav.use': 'Quick Start',
  'nav.arch': 'Architecture',
  'nav.workbench': 'Open Workbench',
  'hero.eyebrow': 'Latest Highlights: Business Flow View & Expression Preview',
  'hero.title': 'BPMN 2.0, powered by<br><span class="accent">one Pure MoonBit core</span>.',
  'hero.lead': 'Parse, lint, lay out, edit, diff, simulate, and render BPMN 2.0 diagrams from a single MoonBit codebase — shipping as a Native CLI, JS ESM, Wasm-GC, and a local browser Workbench.',
  'hero.cta.workbench': 'Try Live Workbench →',
  'hero.cta.start': 'Quick Start',
  'pill.bfv': 'Business Flow View',
  'pill.expr': 'XPath / FEEL / UEL',
  'pill.xsd': 'Offline XSD & WSDL',
  'pill.engine': 'Camunda / Flowable CI',
  'pill.jp': 'Unicode 17.0 CJK Labels',
  'hero.badge': 'NEW',
  'hero.previewTitle': 'BFV-001 · Business Flow View',
  'hero.mode.collapsed': 'Collapsed',
  'hero.mode.expanded': 'Expanded',
  'hero.m.human': '<strong>Human</strong> 6',
  'hero.m.auto': '<strong>Automatic</strong> 1',
  'hero.m.stores': '<strong>Stores</strong> 2',
  'hero.note.collapsed': '2 virtual procedure groups collapsed',
  'hero.note.expanded': 'All 5 grouped tasks expanded inline',
  'hero.footer': 'Non-destructive projection — never edits source XML, lane ownership, or DI',
  'hero.footer.link': 'How it works ↓',
  'bfv.kicker': 'FEATURE SPOTLIGHT · PR #104',
  'bfv.title': 'Business Flow View — built for process inventories & stakeholder reviews',
  'bfv.desc': 'Project strict BPMN 2.0 models into a deterministic vertical swimlane view that business stakeholders can read at a glance — across Viewer, Compare, CLI, JS, Wasm-GC, and MoonBit.',
  'bfv.tab.diagram': 'Projection Model',
  'bfv.tab.cli': 'CLI & JS API',
  'bfv.tab.config': 'Config JSON & Embedded Metadata',
  'bfv.tab.xml': 'BFV-001.bpmn',
  'bfv.cliHeader': 'Native CLI (bpmn)',
  'bfv.cfgHeader': 'External Config (@f12o/bpmn/business-flow.schema.json)',
  'bfv.extHeader': 'Embedded BPMN extensionElements',
  'bfv.xmlLink': 'View full file on GitHub ↗',
  'bfv.c1.title': 'Non-destructive projection',
  'bfv.c1.body': 'Switching to <strong>Business Flow</strong> never mutates source BPMN XML, lane ownership, subprocess scope, or DI. Switch back to <strong>Standard</strong> anytime.',
  'bfv.c2.title': 'Virtual procedure grouping',
  'bfv.c2.body': 'Linear regular tasks in one lane collapse into virtual groups while branches, joins, events, data handoffs, and explicit operations stay visible. Expand any group with <code>expanded: [\'T1\']</code> or a click.',
  'bfv.c3.title': 'System lane separation & counts',
  'bfv.c3.body': 'Place system lanes on the right with <code>systemLane: \'right\'</code>. Track Human vs Automatic counts, Electronic vs Paper media, Data Stores, and potential reentry diagnostics.',
  'bfv.c4.title': 'Structure-driven & deterministic',
  'bfv.c4.body': 'Labels never drive classification. The formatter uses stable document order and scores crossings, bends, and length on a fixed 220×100 / 320-wide grid.',
  'new.kicker': 'RECENT CAPABILITIES · PR #96 – #103',
  'new.title': 'Recent validation, expression & interchange upgrades',
  'new.desc': 'Beyond SVG rendering, recent releases add offline multi-document validation, sample expression evaluation, vendor profile checks, and schema-driven editing.',
  'new.expr.title': 'XPath 1.0 / FEEL / UEL Expression Preview',
  'new.expr.desc': 'Evaluate gateway conditions against plain JSON samples via <code>@f12o/bpmn/expressions</code> with zero script loading or service calls. Inspect overlapping exclusive paths and unresolved conditions locally.',
  'new.expr.sample': 'Sample JSON input:',
  'expr.p.high': 'amount: 12000, vip: true',
  'expr.p.mid': 'amount: 4500, vip: false',
  'expr.p.missing': 'amount: null',
  'expr.th.flow': 'Flow',
  'expr.th.expr': 'Expression',
  'expr.th.lang': 'Language',
  'expr.th.res': 'Result',
  'new.val.title': 'Offline Model & External Import Validation',
  'new.val.desc': '<code>validateModel(bpmn, { xml }, { imports, appearance: true })</code> unifies XSD validation (<code>BPMN20.xsd</code>), BPMN 2.0.2 semantic rules (Clauses 7/9/10), and DI appearance checks in one report.',
  'new.val.i1': 'Zero network fetches — resolve trusted <code>.bpmn</code>, <code>.xsd</code>, and <code>.wsdl</code> files from an in-memory catalog',
  'new.val.i2': 'Static checks for XML Schema 1.0, WSDL 1.1/2.0, SOAP/HTTP, WS-Policy, and selected WCF assertions',
  'new.val.i3': 'Runs XSD checks in an isolated Worker and rejects <code>&lt;!DOCTYPE</code> input',
  'new.vendor.title': 'Vendor Profile & Engine Interchange Checks',
  'new.vendor.desc': 'Pass <code>vendors: true</code> to validate built-in engine extensions across root and imported BPMN documents — including child counts, conditional attributes, and scoped references.',
  'vendor.custom': '+ Custom Namespaces',
  'new.vendor.foot': 'Enable <code>warnUnknown: true</code> to flag unrecognized declarations. Executable exports are verified in CI against Camunda 7.24.0 and Flowable 7.2.0.',
  'new.editor.title': 'Schema-Driven Model Editor & Protected Exchange',
  'new.editor.desc': 'Use <strong>Edit model</strong> in the Workbench or <code>@f12o/bpmn/catalog</code> to edit attributes, insert schema-valid children, reorder siblings, and remove elements with reference awareness.',
  'new.editor.i1': 'Edit vendor attributes safely via <code>setExtensionElement</code> / <code>removeExtensionElement</code>',
  'new.editor.i2': 'Protect vendor extension subtrees and audit renames with <code>prepareModelerExchange</code>',
  'new.editor.i3': 'Verified against the pinned MIWG round-trip corpus with Chromium visual regression tests',
  'new.layout.badge': 'Core Toolkit',
  'new.layout.title': '4-Direction Layout, Simulation & Unicode 17',
  'new.layout.desc': 'Preserve authored DI by default or regenerate diagrams in <code>LR / RL / TB / BT</code> with crossing reduction, token simulation, and accurate CJK text wrapping.',
  'new.layout.i1': 'Unicode 17.0 grapheme widths (including half-width kana and Japanese multiline labels)',
  'new.layout.i2': 'Inclusive Gateway splits/joins, manual Boundary Timer triggers, and None Throw milestones',
  'new.layout.i3': 'UTF-8, US-ASCII, Shift_JIS, UTF-16LE/BE input and Interoperable BPMN export',
  'use.kicker': 'GET STARTED',
  'use.title': 'Four surfaces, one consistent engine',
  'use.desc': 'Use the exact same core in CI, Node.js, browsers, MoonBit projects, or directly in the local browser Workbench.',
  'use.tab.cli': 'Native CLI',
  'arch.kicker': 'SINGLE SOURCE OF TRUTH',
  'arch.title': 'Zero uploads. Everything runs locally.',
  'arch.desc': 'The browser Workbench (Modeler, Viewer, and two-file Compare) runs the same MoonBit core directly in your browser. Inspect, edit, switch to Business Flow View, and diff sensitive process diagrams without uploading files anywhere.',
  'arch.cta': 'Open Live Workbench →',
  'arch.matrix': 'Functional Coverage Matrix ↗',
  'footer.copy': 'Pure MoonBit BPMN 2.0 Toolkit',
  'footer.repo': 'Repository',
  'footer.changes': 'CHANGES.md',
  'footer.wb': 'Workbench',
  'common.copy': 'Copy',
};

const JA_ORIGINALS = new Map();
let currentLang = 'ja';
let currentHeroMode = 'collapsed';
let currentExprPreset = 'high';

function renderHeroSvg() {
  const host = document.getElementById('hero-svg-host');
  const note = document.getElementById('hero-mode-note');
  if (!host) return;
  host.innerHTML = BFV_SVG[currentLang][currentHeroMode];
  if (note) {
    const key = currentHeroMode === 'collapsed' ? 'hero.note.collapsed' : 'hero.note.expanded';
    note.textContent = currentLang === 'en'
      ? I18N_EN[key]
      : (currentHeroMode === 'collapsed' ? '仮想グループ: 2件を折りたたみ中' : '仮想グループを展開し全 5 ステップを表示中');
  }
}

function renderArchSvg() {
  const host = document.getElementById('arch-svg-host');
  if (!host) return;
  host.innerHTML = ARCH_SVG[currentLang];
}

function renderExprDemo() {
  const tbody = document.getElementById('expr-tbody');
  const verdict = document.getElementById('expr-verdict');
  const preset = EXPR_PRESETS[currentExprPreset];
  if (!tbody || !verdict || !preset) return;

  tbody.innerHTML = preset.rows.map((r) => `
    <tr>
      <td>${currentLang === 'en' ? `<code>${r.flowEn}</code>` : r.flowJa}</td>
      <td><code>${r.expr}</code></td>
      <td>${r.lang}</td>
      <td><span class="res-pill res-${r.status}">${currentLang === 'en' ? r.textEn : r.textJa}</span></td>
    </tr>
  `).join('');

  verdict.className = preset.warn ? 'expr-verdict warn' : 'expr-verdict';
  verdict.textContent = currentLang === 'en' ? preset.en : preset.ja;
}

function applyLanguage(lang) {
  currentLang = lang;
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!JA_ORIGINALS.has(el)) {
      JA_ORIGINALS.set(el, el.innerHTML);
    }
    if (lang === 'en' && I18N_EN[key]) {
      el.innerHTML = I18N_EN[key];
    } else if (lang === 'ja' && JA_ORIGINALS.has(el)) {
      el.innerHTML = JA_ORIGINALS.get(el);
    }
  });
  const toggle = document.getElementById('lang-toggle');
  if (toggle) toggle.textContent = lang === 'ja' ? 'EN' : '日本語';
  renderHeroSvg();
  renderArchSvg();
  renderExprDemo();
}

// Wire up interactions
document.querySelectorAll('[data-hero-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-hero-mode]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentHeroMode = btn.getAttribute('data-hero-mode') || 'collapsed';
    renderHeroSvg();
  });
});

document.querySelectorAll('[data-bfv-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-bfv-tab');
    document.querySelectorAll('[data-bfv-tab]').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('[data-bfv-panel]').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.querySelector(`[data-bfv-panel="${target}"]`)?.classList.add('active');
  });
});

document.querySelectorAll('[data-surface-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-surface-tab');
    document.querySelectorAll('[data-surface-tab]').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('[data-surface-panel]').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.querySelector(`[data-surface-panel="${target}"]`)?.classList.add('active');
  });
});

document.querySelectorAll('[data-expr-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-expr-preset]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentExprPreset = btn.getAttribute('data-expr-preset') || 'high';
    renderExprDemo();
  });
});

document.querySelectorAll('[data-copy-target]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const id = btn.getAttribute('data-copy-target');
    const code = id ? document.getElementById(id)?.textContent ?? '' : '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      const prev = btn.textContent;
      btn.textContent = currentLang === 'en' ? 'Copied!' : 'コピー済';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    } catch {
      // Clipboard API unavailable
    }
  });
});

document.getElementById('lang-toggle')?.addEventListener('click', () => {
  applyLanguage(currentLang === 'ja' ? 'en' : 'ja');
});

// Initial render
renderHeroSvg();
renderArchSvg();
renderExprDemo();
