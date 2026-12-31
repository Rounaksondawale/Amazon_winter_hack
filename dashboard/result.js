/*!
 * RecipeResult: shows the finished recipe, its spoken audio and a photo of the dish.
 * On the hosted page it asks the API (recipe_web) for the example recipe. Run locally, it reads
 * files copied by hand out of the S3 bucket (nothing is made up when they are missing):
 *   data/recipe.json        recipes/<job>.json
 *   data/audio/             everything in audio/<job>/  (audio.json and the mp3 files)
 *   photos/dish.jpg         your photo of the cooked dish (optional)
 * Usage: RecipeResult('#recipe');   or RecipeResult('#recipe', { recipe, audio }) to show other data
 */
(function (global) {
  'use strict';

  const CSS = `
.res{display:grid;grid-template-columns:minmax(0,320px) minmax(0,1fr);gap:24px;align-items:start}
.res-card{background:#fff;border:1px solid var(--border);border-radius:20px;padding:22px 24px;box-shadow:0 10px 26px -18px rgba(13,83,175,.35)}
.res-side{display:grid;gap:16px}
.res-side img{display:block;width:100%;border-radius:20px}
.res-play{display:flex;flex-direction:column;gap:8px}
.res-play .btn{justify-content:center}
.res-say{background:var(--secondary);border-radius:12px;padding:12px 14px;font-size:16px;line-height:1.6}
.res h3{font-size:clamp(20px,2.4vw,28px);margin:0 0 12px}
.res h4{font:500 11px var(--font-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--primary);margin:16px 0 6px}
.res ul,.res ol{margin:0;padding-left:20px}
.res li{margin:5px 0;line-height:1.5}
.res li.hot{background:#fff1c9;border-radius:8px;padding:2px 8px}
.res small{color:var(--muted)}
.res-empty code{font-family:var(--font-mono);color:var(--primary)}
@media(max-width:760px){.res{grid-template-columns:1fr}}`;

  /* Where an amount came from, in the same words as the .md copy of the recipe. */
  const SOURCE = { video: 'estimated from the video', calibrated: 'her usual measure',
    calibrated_similar: 'matched to her measure for a similar word', suggested: 'our suggestion, not shown' };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const json = url => fetch(url, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);

  async function RecipeResult(target, given) {
    const host = document.querySelector(target);
    if (!document.getElementById('res-style')) {
      const style = document.createElement('style');
      style.id = 'res-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    let data = given || await json('api/example');
    if (!data) {
      const [recipe, audio] = await Promise.all([json('data/recipe.json'), json('data/audio/audio.json')]);
      data = { recipe, audio };
    }
    const { recipe, audio } = data;
    if (!recipe) {
      host.innerHTML = `<div class="res-card res-empty"><h3>The recipe is not added yet.</h3>
        <p>Copy these from the S3 bucket into <code>dashboard/</code>, then reload:</p>
        <ul><li><code>recipes/&lt;job&gt;.json</code> → <code>data/recipe.json</code></li>
        <li>everything in <code>audio/&lt;job&gt;/</code> → <code>data/audio/</code></li>
        <li>your photo of the dish → <code>photos/dish.jpg</code></li></ul></div>`;
      return;
    }
    const parts = audio?.parts || [];
    const name = p => p.name === 'ingredients' ? 'Ingredients' : p.name.replace('step-', 'Step ');
    host.innerHTML = `<div class="res">
      <div class="res-side">
        ${given ? '' : `<img src="photos/dish.jpg" alt="${esc(recipe.title)}, cooked">`}
        ${parts.length ? `<div class="res-card res-play">${parts.map((p, i) =>
          `<button type="button" class="btn${i ? ' ghost' : ''}" data-i="${i}">▶ Hear ${esc(name(p))}</button>`).join('')}<p class="res-say" aria-live="polite" hidden></p></div>` : ''}
      </div>
      <article class="res-card">
        <h3>${esc(recipe.title)}</h3>
        <h4>Ingredients</h4>
        <ul>${(recipe.ingredients || []).map(g => {
          const why = [SOURCE[g.amount_source], g.needs_check && 'please check'].filter(Boolean).join(', ');
          return `<li${/elaichi|cardamom/i.test(g.name) ? ' class="hot"' : ''}><b>${esc(g.amount)}</b> ${esc(g.name)}${why ? ` <small>(${esc(why)})</small>` : ''}</li>`;
        }).join('')}</ul>
        <h4>Steps</h4>
        <ol>${(recipe.steps || []).map(s => `<li>${esc(s.instruction)}${s.cooking_time ? ` <small>(${esc(s.cooking_time)})</small>` : ''}</li>`).join('')}</ol>
      </article>
    </div>`;
    const photo = host.querySelector('img');
    photo?.addEventListener('error', () => photo.remove());

    /* one sound at a time; pressing the playing button stops it */
    let playing = null, button = null;
    const say = host.querySelector('.res-say');    // the words being spoken
    const stop = () => {
      if (!playing) return;
      playing.pause();
      button.textContent = button.textContent.replace('■ Stop', '▶ Hear');
      playing = button = null;
      say.hidden = true;
    };
    host.querySelector('.res-play')?.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      const again = b === button;
      stop();
      if (again) return;
      const part = parts[b.dataset.i];
      playing = new Audio(part.url || `data/audio/${encodeURIComponent(part.file)}`);
      button = b;
      b.textContent = b.textContent.replace('▶ Hear', '■ Stop');
      say.textContent = part.text || '';
      say.hidden = !part.text;
      b.after(say);
      playing.addEventListener('ended', stop);
      playing.play().catch(() => { stop(); b.textContent = 'Audio file not found'; });
    });
  }

  global.RecipeResult = RecipeResult;
})(window);
