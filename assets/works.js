// 首頁可連續瀏覽全部作品，案例頁則在同一系列內切換。
const workPreview = (() => {
  const services = {
    banner: {
      category: '網頁 Banner · 概念設計',
      detail: '依據品牌風格與活動需求，整合商品特色及行銷資訊，打造適用於網站與電商平台的主視覺。',
    },
    social: {
      category: '社群圖 · 品牌案例',
      detail: '結合品牌調性與內容主題，透過一致的視覺編排，建立具辨識度的社群形象。',
    },
    card: {
      category: '個人／企業名片 · 平面設計',
      detail: '依據個人風格或企業品牌識別，透過細緻的版面編排與色彩搭配，呈現兼具質感與辨識度的專業形象。',
    },
  };
  const groups = [
    {
      service: 'banner',
      slides: [
        ['embedded/13f882c5c0d75d83.webp', '夏日飲品上市'],
      ],
    },
    {
      service: 'banner',
      slides: [
        ['portfolio/fashion-sale-luxe.webp', '服飾年末折扣｜極簡款'],
        ['portfolio/fashion-sale-simple.webp', '服飾年末折扣｜粉彩款'],
        ['portfolio/fashion-mockup-dark.webp', '服飾年末折扣｜街頭款'],
        ['portfolio/fashion-mockup-bright.webp', '服飾年末折扣｜櫥窗款'],
      ],
    },
    {
      service: 'social',
      slides: [
        ['embedded/a00833e3d1c7e860.webp', 'BONO｜羽球專題'],
        ['embedded/1de1eeab6411d087.webp', 'BONO｜上班族專題'],
        ['embedded/e97f2f1d129e99d4.webp', 'BONO｜按摩專題'],
        ['embedded/aea0ac038addfd90.webp', 'BONO｜久坐族專題'],
      ],
    },
    {
      service: 'card',
      slides: [
        ['embedded/8030fa6de15f5cd5.webp', '設計師名片｜橙白雙面'],
        ['embedded/c9c11629fa37702a.webp', '騰翔名片｜藏青與金'],
      ],
    },
  ];
  const allWorks = groups.flatMap(group => group.slides.map(([file, title]) => ({
    group, title, src: new URL(file, document.currentScript.src).href,
  })));
  const calculator = new URL(document.querySelector('a[href*="calculator"][href*="service="]').href);
  const dialog = document.createElement('dialog');
  dialog.className = 'work-preview';
  dialog.setAttribute('aria-labelledby', 'work-title');
  dialog.innerHTML = `
    <div class="work-panel">
      <div class="work-tools">
        <span class="work-category"></span>
        <button type="button" aria-label="關閉作品預覽" autofocus>×</button>
      </div>
      <div class="work-stage"><img alt="" draggable="false"></div>
      <div class="work-caption">
        <div class="work-info" aria-live="polite" aria-atomic="true">
          <h2 id="work-title"></h2><p></p>
        </div>
        <div class="work-actions">
          <div class="work-paging">
            <button type="button" aria-label="上一張作品">←</button>
            <span></span>
            <button type="button" aria-label="下一張作品">→</button>
          </div>
          <a class="work-quote">試算同類設計 <span aria-hidden="true">→</span></a>
        </div>
      </div>
    </div>`;
  document.body.append(dialog);
  const stage = dialog.querySelector('.work-stage');
  const image = stage.querySelector('img');
  const paging = dialog.querySelector('.work-paging');
  const estimate = dialog.querySelector('.work-quote');
  let works = [];
  let index = 0;

  function display(next) {
    index = (next + works.length) % works.length;
    const work = works[index];
    const service = services[work.group.service];
    image.alt = work.title;
    image.src = work.src;
    dialog.querySelector('.work-category').textContent = service.category;
    dialog.querySelector('h2').textContent = work.title;
    dialog.querySelector('p').textContent = service.detail;
    paging.hidden = works.length === 1;
    paging.querySelector('span').textContent = (index + 1) + ' / ' + works.length;
    calculator.search = '?service=' + work.group.service;
    estimate.href = calculator.href;
  }

  function open(src, seriesOnly = false) {
    const selected = allWorks.find(work => work.src === src);
    if (!selected || typeof dialog.showModal !== 'function') return false;
    works = seriesOnly
      ? [selected, ...allWorks.filter(work => work.group === selected.group && work !== selected)]
      : allWorks;
    display(works.indexOf(selected));
    dialog.showModal();
    return true;
  }

  dialog.querySelector('.work-tools button').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  paging.querySelector('button:first-child').onclick = () => display(index - 1);
  paging.querySelector('button:last-child').onclick = () => display(index + 1);
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    display(index + (event.key === 'ArrowRight' ? 1 : -1));
  });
  let swipeX;
  stage.addEventListener('pointerdown', event => {
    if (event.isPrimary) swipeX = event.clientX;
  });
  stage.addEventListener('pointercancel', () => { swipeX = undefined; });
  stage.addEventListener('pointerup', event => {
    if (!event.isPrimary || swipeX === undefined) return;
    const dx = event.clientX - swipeX;
    swipeX = undefined;
    if (Math.abs(dx) > 45) display(index + (dx < 0 ? 1 : -1));
  });
  document.querySelectorAll('.case-preview').forEach(link => {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (open(link.href, true)) event.preventDefault();
    });
  });
  return { open, dialog };
})();
