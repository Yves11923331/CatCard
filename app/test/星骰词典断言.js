'use strict';
const assert=require('node:assert/strict');

// 商店与词典、星骰交互共用逐条校验。只通过页面上的按钮和折叠栏切换词条。
async function verifyEntries(page) {
  const names=await page.evaluate(()=>{
    const book=document.querySelector('.cr-book-inner'),names=[];
    const get=s=>book.querySelector(s);
    const title=()=>get('.cr-definition h1').firstChild.textContent.trim();
    for(let k=0;k<3;k++) {
      get(`[data-group="${k}"]`).click();
      if(book.querySelectorAll('[data-meaning]').length!==12) throw Error(`第${k+1}组应有十二项`);
      for(let i=0;i<12;i++) {
        get(`[data-meaning="${i}"]`).click();
        const x=MoKa.diceLexicon[k][i],y=MoKa.diceLexicon[k][x.pair];
        const art=get('.cr-definition'),check=(ok,msg)=>{if(!ok) throw Error(`${x.name}：${msg}`);};
        const text=s=>art.querySelector(s).innerText.trim();
        check(title()===x.name && text('h1 .sub')===x.cue,'标题与提示词');
        names.push(title());
        check(get(`[data-meaning="${i}"][aria-pressed="true"]`) && get(`[data-group="${k}"][aria-pressed="true"]`),'索引选中态');
        check(art.querySelector('.definition').offsetHeight && x.def && text('.definition')===x.def,'词义正文');
        check(art.querySelector('button.facts').offsetHeight && x.tech && text('.facts')===x.tech,'占星基础入口');
        const folds=[...art.querySelectorAll('details')];
        check(folds.length===3 && folds.every(f=>!f.open),'换词后关键词、常见表现、辨析均收起');
        const [keywords,example,contrast]=folds;
        const primary=[...keywords.querySelector('summary .keys').childNodes].map(n=>n.textContent.trim()).filter(Boolean);
        check(primary.length===3 && primary.every((w,j)=>w===x.primary[j]),'默认三主词');
        keywords.querySelector('summary').click();
        const secondary=[...keywords.querySelectorAll('.more span')].map(n=>n.textContent.trim());
        const rest=x.words.filter(w=>!x.primary.includes(w));
        check(keywords.querySelector('.more').offsetHeight && secondary.length===7 && secondary.every((w,j)=>w===rest[j]) &&
          new Set([...primary,...secondary]).size===10 && x.words.length===10,'展开后七辅词与三主词合为十个不同关键词');
        keywords.querySelector('summary').click();
        check(!keywords.open,'辅词可再次收起');
        example.querySelector('summary').click();
        check(example.querySelector('.more').offsetHeight && x.example && example.innerText.includes(x.example),'展开常见表现');
        contrast.querySelector('summary').click();
        const pair=contrast.querySelector('.pair[data-pair]');
        check(pair.offsetHeight && Number(pair.dataset.pair)===x.pair && pair.innerText.includes(y.name) &&
          contrast.innerText.includes(y.def),'展开辨析并显示对照词义');
        pair.click();
        check(title()===y.name,'对照跳转');
      }
    }
    return names;
  });
  assert.equal(new Set(names).size,36,'三组共 36 条不同词义');
}

const currentTitle=page=>page.locator('.cr-definition h1').evaluate(h=>h.firstChild.textContent.trim());
module.exports={verifyEntries,currentTitle};
