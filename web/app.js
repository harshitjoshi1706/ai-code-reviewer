const byId = id => document.getElementById(id);
const result = byId('result');
async function api(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function element(tag, text, parent, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  if (parent) parent.append(node);
  return node;
}
const code = byId('code'), language = byId('language'), filter = byId('filter');
const highlight = byId('highlight'), numbers = byId('numbers');
let sample, standards = '', current = null, busy = false, draft = null;
document.querySelectorAll('svg:not([viewBox])').forEach(icon => icon.setAttribute('viewBox','0 0 24 24'));

function message(text = '', error = false) {
  byId('status').textContent = text;
  byId('status').className = error ? 'error' : '';
}
function syncScroll() {
  highlight.scrollTop = numbers.scrollTop = code.scrollTop;
  highlight.scrollLeft = code.scrollLeft;
}
function cursor() {
  const lines = code.value.slice(0,code.selectionStart).split('\n');
  byId('position').textContent = 'Ln '+lines.length+', Col '+(lines[lines.length-1].length+1);
}
function paint() {
  const source = code.value;
  const lines = source.split('\n').length;
  numbers.textContent = Array.from({length:lines},(_,i)=>i+1).join('\n');
  byId('count').textContent = source.length.toLocaleString()+' chars';
  highlight.replaceChildren();
  // Cosmetic token coloring only. Source is always inserted as text.
  if (source.length > 12000) {
    highlight.textContent = source + "\n";
    cursor(); syncScroll(); return;
  }
  const tokens = /(#.*|\/\/.*)|("""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`[^`\n]*`)|(\b(?:if|in|for|while|def|class|return|from|import|else|elif|try|except|raise|True|False|None|const|var|let|new|function|async|await|public|private|static|void|true|false|null)\b)|(\b\d+\b)|(\b\w+(?=\())/g;
  let end = 0;
  for (const match of source.matchAll(tokens)) {
    highlight.append(source.slice(end,match.index));
    element('span',match[0],highlight,['comment','str','kw','num','fn'][match.slice(1).findIndex(Boolean)]);
    end = match.index+match[0].length;
  }
  highlight.append(source.slice(end)+'\n');
  cursor(); syncScroll();
}
function snapshot() { return {code:code.value, language:language.value, standards}; }
function display(data, review = null) {
  current = review;
  code.value = data.code;
  language.value = data.language;
  standards = data.standards || '';
  byId('standardsBtn').classList.toggle('active',!!standards);
  byId('title').textContent = current ? 'Review #'+current.id : 'New review';
  byId('new').hidden = !current && !draft;
  byId('new').textContent = draft ? 'Back to draft' : 'New review';
  byId('empty').hidden = !!current;
  result.hidden = !current;
  filter.hidden = !current?.result.findings.length;
  filter.value = '';
  byId('total').textContent = current?.result.findings.length || 0;
  result.replaceChildren();
  if (current) renderReview(current);
  code.scrollTop = code.scrollLeft = result.scrollTop = 0;
  code.setSelectionRange(0,0);
  paint();
}
function changed() {
  message();
  if (current) {
    const start = code.selectionStart, top = code.scrollTop, left = code.scrollLeft;
    display(snapshot());
    code.setSelectionRange(start,start);
    code.scrollTop = top; code.scrollLeft = left;
  } else paint();
}
code.oninput = changed;
language.onchange = changed;
code.onscroll = syncScroll;
for (const event of ['keyup','click','select','selectionchange']) code.addEventListener(event,cursor);
code.onkeydown = e => {
  if (e.key === 'Tab' && !e.shiftKey && !code.disabled) {
    e.preventDefault();
    code.setRangeText('    ',code.selectionStart,code.selectionEnd,'end');
    changed();
  }
};
document.onkeydown = e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !document.querySelector('dialog[open]')) byId('submit').click();
};
byId('clear').onclick = () => { code.value = ''; changed(); code.focus(); };
byId('new').onclick = () => {
  const next = draft || {code:'',language:language.value,standards};
  draft = null; display(next); message(); code.focus();
};
byId('import').onclick = () => byId('file').click();
byId('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || busy) return;
  await task(async () => {
    if (file.size > 48000) throw Error('Import a snippet up to 12,000 characters.');
    const text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if (text.includes('\0') || !text.trim() || text.length > 12000) throw Error('Choose a UTF-8 text file with 1–12,000 characters.');
    const ext = file.name.split('.').pop().toLowerCase();
    const type = new Map([['py','python'],['ts','typescript'],['tsx','typescript'],['js','javascript'],['jsx','javascript'],['java','java']]);
    display({code:text,language:type.get(ext)||'other',standards});
  });
};
byId('standardsBtn').onclick = () => {
  byId('standards').value = standards;
  byId('rules').returnValue = '';
  byId('rules').showModal();
};
byId('rules').onclose = () => {
  if (byId('rules').returnValue !== 'apply') return;
  const next = byId('standards').value.trim();
  if (next !== standards) {
    standards = next; changed();
    byId('standardsBtn').classList.toggle('active',!!standards);
  }
};

async function task(work, loading = '') {
  if (busy) return;
  busy = true;
  const controls = document.querySelectorAll('main button,main select,#code,#past,.history-item');
  controls.forEach(node => node.disabled = true);
  message(loading);
  try { await work(); message(); }
  catch (error) { message(error.message,true); }
  finally { busy = false; controls.forEach(node => node.disabled = false); }
}
const date = value => new Date(value.replace(' ','T')+'Z').toLocaleString();
byId('past').onclick = () => task(async () => {
  const target = byId('history');
  const rows = await api('/api/reviews');
  target.replaceChildren();
  if (!rows.length) element('p','No saved reviews yet.',target);
  rows.forEach(row => {
    const button = element('button', '#'+row.id+' · '+row.language+' · '+row.mode,target,'history-item');
    element('span',date(row.created_at),button);
    button.onclick = () => {
      byId('drawer').close();
      task(()=>openReview(row.id,true),'Opening review…');
    };
  });
  byId('drawer').showModal();
});
async function openReview(id, preserve) {
  const review = await api('/api/reviews/'+id);
  if (preserve && !current && !draft) draft = snapshot();
  display(review,review);
  if (window.matchMedia('(max-width:950px)').matches) byId('result').parentElement.scrollIntoView();
}
function applyFilter() {
  result.querySelectorAll('article').forEach(card => {
    card.hidden = !!filter.value && card.querySelector('select').value !== filter.value.toLowerCase();
  });
  byId('none').hidden = !filter.value || !!result.querySelector('article:not([hidden])');
}
filter.onchange = applyFilter;
function renderReview(review) {
  const id = review.id;
  element('p',review.mode === 'demo' ? 'Demo sample · fixed findings' : 'AI-generated · verify each finding',result,'tag');
  element('p',review.result.summary,result);
  if (!review.result.findings.length) element('p','No findings returned. This does not guarantee correctness.',result);
  review.result.findings.forEach((f,index) => {
    const card = element('article',undefined,result,'finding');
    const meta = element('div',undefined,card,'meta');
    element('span',f.severity,meta,'badge '+f.severity);
    element('span',f.category,meta);
    if (f.line) {
      const jump = element('button','Line '+f.line,meta,'jump');
      jump.onclick = () => {
        const lines = code.value.split('\n');
        const start = lines.slice(0,f.line-1).reduce((n,line)=>n+line.length+1,0);
        code.focus(); code.setSelectionRange(start,start+lines[f.line-1].length);
        code.scrollTop = (f.line-1)*parseFloat(getComputedStyle(code).lineHeight)-code.clientHeight/2;
        code.scrollLeft = 0; cursor();
      };
    }
    const select = element('select',undefined,meta);
    select.setAttribute('aria-label','Status for '+f.title);
    ['open','resolved','dismissed'].forEach(value=>element('option',value,select));
    select.value = f.status;
    select.onchange = async () => {
      select.disabled = true;
      try {
        await api('/api/reviews/'+id+'/findings/'+index+'/status',{status:select.value});
        f.status = select.value;
        if (current === review) applyFilter();
      } catch (error) { select.value = f.status; element('p',error.message,card); }
      finally { select.disabled = false; }
    };
    element('h3',f.title,card);
    element('p',f.description,card);
    element('strong','Why it matters',card);
    element('p',f.impact,card);
    element('strong','Suggested fix',card);
    element('pre',f.fix,card);
  });
  const none = element('p','No findings match this status.',result);
  none.id = 'none'; none.hidden = true;
  element('h3','Discussion',result);
  const comments = element('div',undefined,result);
  function addComment(c) {
    element('small',date(c.created_at),comments);
    element('p',c.body,comments);
  }
  review.comments.forEach(addComment);
  const form = element('form',undefined,result);
  const input = element('input',undefined,form);
  input.placeholder = 'Add a review comment…';
  input.setAttribute('aria-label','Comment');
  input.required = true; input.maxLength = 2000;
  const button = element('button','Post comment',form,'primary');
  const status = element('p','',form);
  form.onsubmit = async event => {
    event.preventDefault();
    button.disabled = input.disabled = true;
    try {
      const saved = await api('/api/reviews/'+id+'/comments',{body:input.value});
      addComment(saved); input.value = ''; status.textContent = 'Comment saved.';
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = input.disabled = false; result.scrollTop = result.scrollHeight; }
  };
}
function run(demo) {
  const data = demo ? {code:sample,language:'python',standards:'',mode:'demo'} : {...snapshot(),mode:'local'};
  if (!data.code.trim() || data.code.length > 12000) return message('Enter 1–12,000 characters of code.',true);
  if (busy) return;
  const label = byId('submit').querySelector('span');
  label.textContent = 'Reviewing…';
  task(async () => {
    const saved = await api('/api/reviews',data);
    await openReview(saved.id,demo);
  },demo ? 'Loading sample…' : 'Reviewing locally with Ollama. This can take up to three minutes.').finally(()=>label.textContent='Run review');
}
byId('submit').onclick = () => run(false);
byId('demo').onclick = () => run(true);
api('/api/config').then(config => {
  sample = config.sample;
  byId('model').textContent = config.model;
  display({code:sample,language:'python'});
  code.disabled = byId('submit').disabled = byId('demo').disabled = false;
}).catch(error=>message('Unable to load workspace. Restart the server and refresh. '+error.message,true));
