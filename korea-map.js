/* 한국 시도 코로플레스 지도. /static/korea-provinces.min.geojson 을 로드해서
 * #koreaMap SVG 안에 path 들을 그리고, renderKoreaMap(regionMix) 호출 시
 * 각 시도를 정복 수에 따라 파란 그라데이션으로 색칠한다.
 */
(function () {
  let geo = null;
  let pathById = {}; // si_do name -> <path>
  let bbox = null;
  const VIEW_W = 800;
  const VIEW_H = 920;
  const PADDING = 12;

  async function loadGeo() {
    if (geo) return geo;
    const res = await fetch('./korea-provinces.min.geojson', { cache: 'force-cache' });
    geo = await res.json();
    return geo;
  }

  function computeBBox(features) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function walk(coords) {
      if (typeof coords[0] === 'number') {
        const [x, y] = coords;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      } else {
        coords.forEach(walk);
      }
    }
    features.forEach(f => walk(f.geometry.coordinates));
    return { minX, minY, maxX, maxY };
  }

  function projector(b) {
    // 등각 투영(equirectangular)을 SVG viewBox에 맞춤. 한국 위경도 비율 보정.
    const lonRange = b.maxX - b.minX;
    const latRange = b.maxY - b.minY;
    // 한국 위도 약 37도 → 경도 1도 ≈ cos(37) * 위도 1도
    const cosLat = Math.cos(((b.minY + b.maxY) / 2) * Math.PI / 180);
    const aspectAdj = cosLat;
    const wAvail = VIEW_W - PADDING * 2;
    const hAvail = VIEW_H - PADDING * 2;
    const scaleX = wAvail / (lonRange * aspectAdj);
    const scaleY = hAvail / latRange;
    const s = Math.min(scaleX, scaleY);
    const offX = PADDING + (wAvail - lonRange * aspectAdj * s) / 2;
    const offY = PADDING + (hAvail - latRange * s) / 2;
    return ([x, y]) => [
      offX + (x - b.minX) * aspectAdj * s,
      // SVG는 y가 아래로 양수, 위도는 위로 양수 → 뒤집기
      offY + (b.maxY - y) * s,
    ];
  }

  function ringToPath(ring, project) {
    if (!ring.length) return '';
    const pts = ring.map(project);
    return 'M' + pts.map(p => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' L') + ' Z';
  }

  function geometryToPath(geometry, project) {
    const type = geometry.type;
    const coords = geometry.coordinates;
    if (type === 'Polygon') {
      return coords.map(r => ringToPath(r, project)).join(' ');
    }
    if (type === 'MultiPolygon') {
      return coords.flatMap(poly => poly.map(r => ringToPath(r, project))).join(' ');
    }
    return '';
  }

  async function ensureRendered() {
    const svg = document.getElementById('koreaMap');
    if (!svg) return null;
    if (Object.keys(pathById).length) return svg;

    const g = await loadGeo();
    bbox = computeBBox(g.features);
    const project = projector(bbox);

    const ns = 'http://www.w3.org/2000/svg';
    g.features.forEach(f => {
      const name = f.properties.name;
      const d = geometryToPath(f.geometry, project);
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', '#eef0f3');
      path.setAttribute('data-name', name);
      const title = document.createElementNS(ns, 'title');
      title.textContent = name;
      path.appendChild(title);
      svg.appendChild(path);
      pathById[name] = path;
    });
    return svg;
  }

  function colorFor(t) {
    // t: 0~1, 0이면 옅은 회색, 1이면 진한 파란색
    if (t <= 0) return '#e9edf2';
    // accent-soft -> accent-dark 보간
    // accent-soft #e8f1ff (232,241,255), accent-dark #0A5FCC (10,95,204)
    const a = [232, 241, 255];
    const b = [10, 95, 204];
    const r = Math.round(a[0] + (b[0] - a[0]) * t);
    const gg = Math.round(a[1] + (b[1] - a[1]) * t);
    const bb = Math.round(a[2] + (b[2] - a[2]) * t);
    return `rgb(${r},${gg},${bb})`;
  }

  window.renderKoreaMap = async function renderKoreaMap(regionMix) {
    await ensureRendered();
    const map = {};
    let max = 0;
    let unknown = 0;
    (regionMix || []).forEach(r => {
      if (r.label === '(미상)') { unknown = r.cnt; return; }
      map[r.label] = r.cnt;
      if (r.cnt > max) max = r.cnt;
    });

    Object.entries(pathById).forEach(([name, path]) => {
      const cnt = map[name] || 0;
      const t = max > 0 ? Math.pow(cnt / max, 0.65) : 0; // 감마 보정으로 적은 값 가시화
      path.setAttribute('fill', colorFor(t));
      const titleEl = path.querySelector('title');
      if (titleEl) titleEl.textContent = `${name} · ${cnt}개`;
    });

    // 옆 리스트
    const listEl = document.getElementById('regionList');
    if (listEl) {
      const items = Object.keys(pathById).map(name => ({ name, cnt: map[name] || 0 }));
      items.sort((a, b) => b.cnt - a.cnt);
      const maxList = Math.max(1, ...items.map(i => i.cnt));
      const html = items.map(i => `
        <div class="region-row ${i.cnt === 0 ? 'zero' : ''}">
          <span class="rname">${i.name}</span>
          <span class="rbar-wrap"><span class="rbar" style="width:${(i.cnt / maxList * 100).toFixed(1)}%"></span></span>
          <span class="rcnt">${i.cnt.toLocaleString('ko-KR')}</span>
        </div>
      `).join('');
      const unknownRow = unknown > 0 ? `
        <div class="region-row" style="margin-top:8px;border-top:1px dashed var(--line);padding-top:10px">
          <span class="rname" style="color:#aaa">위치 미상</span>
          <span></span>
          <span class="rcnt" style="color:#aaa">${unknown.toLocaleString('ko-KR')}</span>
        </div>
      ` : '';
      listEl.innerHTML = html + unknownRow;
    }
  };
})();
