/*!
 * PipelineFlow: the end-to-end data flow of Andaaz Se. Wide screens get an AWS architecture diagram; phones get it drawn as a compact grid that fits one screen:
 * numbered cards read left to right, each showing the file it hands to the next.
 * Vanilla JS, no dependencies, no build step. It brings its own styles and picks up the page's colors and fonts.
 *
 * To put it on the dashboard:
 *   <section id="flow"><div class="wrap"><div id="pipeline"></div></div></section>
 *   <script src="pipeline-flow.js"></script>
 *   <script>PipelineFlow('#pipeline');</script>
 *
 * It only describes the pipeline and calls nothing; the diagram loads its AWS icons from aws/. To change a step, edit STEPS below.
 * A second argument replaces the list: PipelineFlow('#pipeline', mySteps).
 */
(function (global) {
  'use strict';

  /* out: the file (or result) handed to the next step. */
  const STEPS = [
    { icon: '🎬', title: 'Cooking video', service: 'Amazon S3',
      text: 'A cooking video is uploaded to the bucket.',
      out: 'video.mp4' },
    { icon: '🎙️', title: 'Speech to text', service: 'Lambda 1 · Amazon Transcribe',
      text: 'Turns the Hindi-English speech into words with timings.',
      out: 'transcripts/<job>.json' },
    { icon: '🔍', title: 'Find the unclear moments', service: 'Lambda 2 · Gemini',
      text: 'Builds sentences and picks the ones that words alone cannot explain, such as “thoda sa”.',
      out: 'analysis/<job>.json' },
    { icon: '👀', title: 'Watch those moments', service: 'Lambda 3 · Gemini vision',
      text: 'Looks at the video only around the flagged sentences, 4 seconds before and after.',
      out: 'vdoanalysis/<job>.json' },
    { icon: '📝', title: 'Write the recipe', service: 'Lambda 4 · recipe agent',
      text: 'Combines the words and the video details into ingredients, steps and tips, then checks them in code.',
      out: 'recipes/<job>.json' },
    { icon: '🔊', title: 'Read it aloud', service: 'Lambda 5 · Gemini + Amazon Polly',
      text: 'Rewrites the recipe in Hinglish and speaks it, one mp3 for the ingredients and one per step.',
      out: 'audio/<job>/' },
    { icon: '🍲', title: 'Recipe you can follow', service: 'Andaaz Se',
      text: 'A written and spoken recipe for someone cooking the dish for the first time.' },
  ];

  const CSS = `
.pflow{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px 28px}
.pflow li{position:relative;display:flex}
.pflow li:last-child{grid-column:span 2}
.pflow li+li::before{content:'➜';position:absolute;left:-22px;top:50%;margin-top:-10px;font-size:14px;line-height:20px;color:var(--primary,#0d53af);animation:pflow-nudge 1.2s ease-in-out infinite alternate}
.pflow-card{flex:1;min-width:0;display:flex;flex-direction:column;padding:14px 16px;background:rgba(255,255,255,.75);border:1px solid rgba(255,255,255,.95);border-radius:16px;box-shadow:0 10px 26px -18px rgba(13,83,175,.45)}
.pflow-top{display:flex;align-items:center;gap:10px;margin-bottom:8px}
.pflow-icon{position:relative;flex:none;width:40px;height:40px;border-radius:11px;display:grid;place-items:center;font-size:20px;background:linear-gradient(135deg,var(--ice,#a6d8fa),var(--sky,#2784d5))}
.pflow-icon b{position:absolute;top:-7px;left:-7px;min-width:20px;height:20px;border-radius:999px;display:grid;place-items:center;background:var(--primary,#0d53af);color:#fff;font:500 10px var(--font-mono,monospace)}
.pflow h3{font-size:13.5px;margin:0}
.pflow-service{font:500 10.5px var(--font-mono,monospace);color:var(--muted,#414e60)}
.pflow-card p{margin:6px 0 0;font-size:12.5px;line-height:1.45;color:var(--muted,#414e60)}
.pflow code{align-self:flex-start;margin-top:auto;max-width:100%;overflow-wrap:anywhere;font:500 10.5px var(--font-mono,monospace);color:var(--primary,#0d53af);background:#fff;border:1px solid var(--border,rgba(30,46,71,.16));border-radius:7px;padding:2px 8px}
.pflow p+code{position:relative;top:4px}
@keyframes pflow-nudge{from{transform:translateX(-3px)}to{transform:translateX(3px)}}
@media(max-width:1000px){
  .pflow{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:700px){
  /* one compact row per step, so a phone still shows the whole flow */
  .pflow{grid-template-columns:1fr;gap:6px}
  .pflow li:last-child{grid-column:auto}
  .pflow li+li::before{display:none}
  .pflow-card{flex-direction:row;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px}
  .pflow-top{margin:0;min-width:0}
  .pflow-icon{width:32px;height:32px;font-size:16px}
  .pflow-card p{display:none}
  .pflow code{align-self:center;margin:0;max-width:40%}
}
@media(prefers-reduced-motion:reduce){
  .pflow li+li::before{animation:none}
}
.parch{display:block;width:100%;height:auto;max-height:calc(100vh - 180px);margin:0 auto;font-family:var(--font-body,system-ui,sans-serif)}
.parch text{text-anchor:middle;fill:var(--fg,#0c1a34);font-size:17px}
.parch .title{font:700 36px var(--font-head,system-ui,sans-serif)}
.parch .h{font:600 18px var(--font-head,system-ui,sans-serif)}
.parch .mono{font:500 16px var(--font-mono,monospace)}
.parch .frame{fill:#fff;stroke:#111;stroke-width:2.5;stroke-dasharray:12 7}
.parch .blue{fill:#dbe8fb}
.parch .yellow{fill:#fdf1cf}
.parch .green{fill:#dcebd9}
.parch .node{fill:#fff}
.parch .num circle{fill:#e8862e}
.parch .num text{fill:#fff;font:700 17px var(--font-mono,monospace)}
.parch .pill{fill:#fdf1cf}
.parch path.a{fill:none;stroke:#111;stroke-width:2.2;stroke-linejoin:round}
.parch path.ev{stroke:#c4620f;stroke-dasharray:8 6;animation:parch-run .8s linear infinite}
.parch path.dash{stroke-dasharray:6 6}
@keyframes parch-run{to{stroke-dashoffset:-14}}
/* the walkthrough: each part glows in turn, in reading order, then it starts over */
.parch .beat{animation:parch-beat 14s linear infinite}
@keyframes parch-beat{0%,8%{filter:drop-shadow(0 0 5px #ff9d2e) drop-shadow(0 0 9px #ff9d2e)}11%,100%{filter:none}}
.parch .beat{cursor:pointer;outline:none}
.parch .beat:hover,.parch .beat:focus-visible{animation:none;filter:drop-shadow(0 0 5px #ff9d2e) drop-shadow(0 0 9px #ff9d2e)}
.parch.picked .beat{animation:none}
.parch.picked .beat.on{filter:drop-shadow(0 0 5px #ff9d2e) drop-shadow(0 0 9px #ff9d2e)}
.parch.picked .beat.near{filter:drop-shadow(0 0 4px #ff9d2e)}
.parch .info,.parch.picked .idle{display:none}
.parch.picked .info{display:block}
.parch .small{font-size:15px;fill:var(--muted,#414e60)}
@media(min-width:701px){.pflow.has-arch{display:none}}
@media(max-width:700px){.parch{display:none}}
@media(prefers-reduced-motion:reduce){.parch path.ev,.parch .beat{animation:none}}`;

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* Work flow poster, read as one path: steps 1 to 3 left to right, a U-turn, then 4 and 5 right to left.
     Each curved arrow carries the file a step saves in Amazon S3; that new file starts the next step. */
  const LAMBDAS = [
    ['Listen', ['Lambda 1 starts', 'a transcription job'], ['Amazon Transcribe', 'speech → timed words']],
    ['Find gaps', ['Lambda 2 builds', 'sentences'], ['Gemini flags the', 'unclear moments']],
    ['Watch', ['Lambda 3 takes clips', 'of those moments'], ['Gemini vision', 'sees the food']],
    ['Write', ['Lambda 4: Gemini', 'agent writes recipe'], ['Code checks it', 'before saving']],
    ['Speak', ['Lambda 5: Gemini', 'rewrites in Hinglish'], ['Amazon Polly', 'makes the mp3s']],
  ];

  const text = (x, y, t, cls = '') => `<text class="${cls}" x="${x}" y="${y}">${esc(t)}</text>`;
  const rect = (cls, x, y, w, h, r = 16) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  const node = (cx, y, lines, w = 220) => rect('node', cx - w / 2, y, w, 56, 14)
    + lines.map((t, i) => text(cx, y + (lines.length > 1 ? 23 + i * 21 : 34), t)).join('');
  const arrow = (d, cls = '') => `<path class="a ${cls}" d="${d}" marker-end="url(#${cls === 'ev' ? 'parch-tip-ev' : 'parch-tip'})"/>`;
  const tip = (id, color) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`;
  const person = (x, y) => `<g fill="#ffd84d"><circle cx="${x}" cy="${y}" r="18"/><path d="M${x - 29} ${y + 62}V${y + 45}a29 25 0 0 1 58 0v17z"/></g>`;
  const cylinder = (x, y) => `<g fill="#ff5a5f" stroke="#fff" stroke-width="2"><path d="M${x - 30} ${y + 10}v42a30 10 0 0 0 60 0v-42"/><ellipse cx="${x}" cy="${y + 10}" rx="30" ry="10" fill="#ff8085"/>
    <path fill="none" d="M${x - 30} ${y + 24}a30 10 0 0 0 60 0M${x - 30} ${y + 38}a30 10 0 0 0 60 0"/></g>`;
  const cloud = (x, y, lines) => `<g transform="translate(${x} ${y})"><path fill="#fff" stroke="#111" stroke-width="2" d="M45 105C5 108-8 62 28 55C20 18 75 2 100 24C125-10 195 2 195 34C240 24 262 82 222 98C224 130 170 138 148 118C125 142 70 138 45 105Z"/>${
    lines.map((t, i) => text(120, 55 + i * 23, t)).join('')}</g>`;
  const layers = (x, y) => `<g fill="#fff" stroke="#111" stroke-width="2.5" stroke-linejoin="round">${
    [24, 12, 0].map(d => `<path d="M${x - 34} ${y + d + 12}L${x} ${y + d}L${x + 34} ${y + d + 12}L${x} ${y + d + 24}Z"/>`).join('')}</g>`;

  /* What the middle panel says when a part is clicked. The first 14 are in the order the walkthrough lights them. */
  const ABOUT = [
    ['Input: a cooking video', 'A video of the dish is uploaded', 'to the Amazon S3 bucket.'],
    ['video.mp4', 'The uploaded video.', 'This new file starts Lambda 1.'],
    ['Step 1 · Listen', 'Amazon Transcribe turns the Hindi-English', 'speech into words with timings.'],
    ['transcripts/', 'The spoken words with their times.', 'This new file starts Lambda 2.'],
    ['Step 2 · Find gaps', 'Picks the sentences that words alone', 'cannot explain, such as “thoda sa”.'],
    ['analysis/', 'The unclear moments and what to look for.', 'This new file starts Lambda 3.'],
    ['Step 3 · Watch', 'Looks at the video around each flagged', 'moment, 4 seconds before and after.'],
    ['vdoanalysis/', 'What the video actually shows.', 'This new file starts Lambda 4.'],
    ['Step 4 · Write', 'Turns words and video details into ingredients,', 'steps and tips, then checks them in code.'],
    ['recipes/', 'The finished recipe, as .json and .md.', 'The new .json file starts Lambda 5.'],
    ['Step 5 · Speak', 'Rewrites the recipe in Hinglish and speaks it:', 'one mp3 for ingredients, one per step.'],
    ['audio/', 'The mp3 files', 'and a list of them.'],
    ['Output: the recipe', 'A recipe you can read and hear,', 'with amounts and the little details.'],
    ['You', 'Someone cooking the dish', 'for the first time.'],
    ['Reference photos', 'Optional photos of items in the kitchen,', 'used by Lambda 3 and Lambda 4.'],
  ];

  /* The arrows that belong to a part are lit with it (a file's part already holds its own arrow). */
  const NEAR = { 0: [1], 2: [1, 3], 4: [3, 5], 6: [5, 7], 8: [7, 9], 10: [9, 11], 12: [11, 13] };

  /* Pointing at a part explains it and lights its arrows. Click (or Enter) pins it; the arrow keys step through;
     Escape or a click elsewhere in the diagram resumes the walkthrough. */
  function interact(svg) {
    const lines = svg.querySelectorAll('.info text');
    let current = null;                               // the pinned part
    const show = k => {
      svg.classList.toggle('picked', k !== null);
      svg.querySelectorAll('.beat').forEach(g => {
        g.classList.toggle('on', Number(g.dataset.k) === k);
        g.classList.toggle('near', (NEAR[k] || []).includes(Number(g.dataset.k)));
      });
      lines.forEach((t, i) => { t.textContent = k === null ? '' : ABOUT[k][i]; });
    };
    const pick = k => { current = k; show(k); };
    const keyOf = e => { const g = e.target.closest('.beat'); return g ? Number(g.dataset.k) : null; };
    svg.addEventListener('mouseover', e => { const k = keyOf(e); show(k ?? current); });
    svg.addEventListener('mouseleave', () => show(current));
    svg.addEventListener('click', e => { const k = keyOf(e); pick(k === current ? null : k); });
    svg.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) {
        const next = ((current ?? keyOf(e) ?? -step) + step + 14) % 14;
        pick(next);
        svg.querySelector(`.beat[data-k="${next}"]`).focus();
      } else if (e.key === 'Escape') pick(null);
      else if (e.key === 'Enter' || e.key === ' ') pick(keyOf(e));
      else return;
      e.preventDefault();
    });
  }

  /* Official AWS architecture icons, kept in aws/ next to the page. */
  const aws = (name, x, y, size = 32) => `<image href="aws/${name}.svg" x="${x}" y="${y}" width="${size}" height="${size}"><title>${
    name.replace('SimpleStorageService', ' S3').replace(/^(AWS|Amazon)/, '$1 ').replace('  ', ' ')}</title></image>`;

  function architecture() {
    const step = (i, x, y) => {                    // x, y: top left corner of the step's box
      const [name, first, second] = LAMBDAS[i], mid = x + 120;
      const logo = ['AmazonTranscribe', '', '', '', 'AmazonPolly'][i];
      return rect('blue', x, y, 240, 210, 20) + text(mid, y + 32, name, 'h') + node(mid, y + 48, first, 216)
        + arrow(`M${mid} ${y + 106}V${y + 128}`) + rect('node', mid - 112, y + 132, 224, 56, 14)
        + second.map((t, n) => text(logo ? mid + 14 : mid, y + 155 + n * 21, t)).join('')
        + (logo ? aws(logo, mid - 109, y + 147, 26) : '')
        + aws('AWSLambda', x + 198, y + 10)
        + `<g class="num"><circle cx="${x + 6}" cy="${y + 6}" r="19"/>${text(x + 6, y + 12, i + 1)}</g>`;
    };
    const beat = (n, body) => `<g class="beat" data-k="${n}" tabindex="0" role="button" aria-label="${esc(ABOUT[n][0])}" style="animation-delay:${n}s">${body}</g>`;
    const file = (x, y, name) => cylinder(x, y) + text(x, y + 78, name, 'mono');
    return `<svg class="parch" viewBox="0 70 1480 730" role="group" aria-label="Work flow. A cooking video is turned into a written recipe with Hinglish audio in five steps: listen, find gaps, watch, write and speak">
      <defs>${tip('parch-tip', '#111')}${tip('parch-tip-ev', '#c4620f')}</defs>
      ${rect('frame', 6, 76, 1468, 718, 34)}

      ${text(100, 112, 'START', 'h')}${person(100, 140)}${arrow('M100 207V216')}
      ${beat(0, rect('green', 30, 220, 140, 130) + text(100, 250, 'Input', 'h') + node(100, 270, ['Cooking', 'video'], 116))}

      ${beat(1, arrow('M170 260C195 185 250 185 286 222', 'ev') + file(230, 232, 'video.mp4'))}
      ${beat(2, step(0, 290, 130))}
      ${beat(3, arrow('M530 225C575 155 635 155 678 222', 'ev') + file(605, 214, 'transcripts/'))}
      ${beat(4, step(1, 680, 130))}
      ${beat(5, arrow('M920 225C965 155 1025 155 1068 222', 'ev') + file(995, 214, 'analysis/'))}
      ${beat(6, step(2, 1070, 130))}
      ${beat(7, arrow('M1312 235C1450 260 1450 580 1314 605', 'ev') + cylinder(1415, 388) + text(1323, 425, 'vdoanalysis/', 'mono'))}
      ${beat(8, step(3, 1070, 500))}
      ${beat(9, arrow('M1070 590C1025 520 965 520 922 587', 'ev') + file(995, 582, 'recipes/'))}
      ${beat(10, step(4, 680, 500))}
      ${beat(11, arrow('M680 590C635 520 575 520 532 587') + file(605, 582, 'audio/'))}
      ${beat(12, rect('green', 390, 540, 140, 130) + text(460, 570, 'Output', 'h') + node(460, 590, ['Recipe', 'text + voice'], 116))}
      ${beat(13, arrow('M390 605C330 540 250 530 180 562') + person(130, 540) + text(130, 628, 'User'))}

      <g class="beat" data-k="14" tabindex="0" role="button" aria-label="Reference photos" style="animation:none">
      ${rect('yellow', 985, 388, 225, 66)}${layers(1030, 396)}${text(1140, 416, 'Reference', 'h')}${text(1140, 440, 'photos')}
      ${aws('AmazonSimpleStorageService', 1192, 374)}
      ${arrow('M1100 388C1100 365 1120 350 1140 343', 'dash')}${arrow('M1100 454C1100 477 1120 490 1140 497', 'dash')}</g>

      ${rect('pill', 336, 370, 608, 104, 30)}
      <g class="idle">${aws('AmazonSimpleStorageService', 356, 402, 38)}${text(666, 404, 'Every file on an arrow is saved in Amazon S3,', 'h')}${text(666, 430, 'and that new file starts the next step.')}${text(666, 458, 'Point at any part to learn more', 'small')}</g>
      <g class="info" aria-live="polite">${text(640, 404, '', 'h')}${text(640, 432, '')}${text(640, 456, '')}</g>
      ${aws('AmazonSimpleStorageService', 152, 206)}${aws('AmazonSimpleStorageService', 512, 526)}

      ${cloud(30, 364, ['Dadi says “thoda sa”…', 'how much is that? 🤔'])}
      ${cloud(20, 646, ['Now I can', 'cook it! 😎'])}

      ${arrow('M560 762H610', 'ev')}${text(705, 768, 'new file starts a step')}
      ${arrow('M850 762H900')}${text(942, 768, 'next')}
      ${arrow('M1010 762H1060', 'dash')}${text(1110, 768, 'reads')}
    </svg>`;
  }

  function PipelineFlow(target, steps = STEPS) {
    const host = typeof target === 'string' ? document.querySelector(target) : target;
    if (!host) throw new Error('PipelineFlow: element not found');
    if (!document.getElementById('pflow-style')) {
      const style = document.createElement('style');
      style.id = 'pflow-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    const arch = steps === STEPS;                  // a custom list of steps is shown as cards only
    host.innerHTML = `${arch ? architecture() : ''}<ol class="pflow${arch ? ' has-arch' : ''}">${steps.map((s, i) => `
      <li>
        <article class="pflow-card">
          <div class="pflow-top">
            <div class="pflow-icon" aria-hidden="true">${esc(s.icon)}<b>${i + 1}</b></div>
            <div><h3>${esc(s.title)}</h3><div class="pflow-service">${esc(s.service)}</div></div>
          </div>
          <p>${esc(s.text)}</p>
          ${s.out ? `<code>${esc(s.out)}</code>` : ''}
        </article>
      </li>`).join('')}
    </ol>`;
    if (arch) interact(host.querySelector('.parch'));
  }

  PipelineFlow.STEPS = STEPS;
  global.PipelineFlow = PipelineFlow;
})(window);
