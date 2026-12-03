/* ============================================================
   app.js — Toàn bộ logic KullAnime (Vanilla JS, ES6+ modular)
   ------------------------------------------------------------
   Gồm: Supabase Client, Cloudinary Upload, YouTube Player,
   Auto-fetch GitHub .ass, AniList API Auto-fill, Rich Text Parser
   (BBCode + Markdown), DOMPurify (chống XSS), Admin Panel,
   Rate limiting & Captcha chống spam.
   ============================================================ */

(function () {
  'use strict';

  /* ──────────────────────────────────────────────────────
     1. KHỞI TẠO TOÀN CỤC
     ────────────────────────────────────────────────────── */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
  // Debounce: gộp chuỗi gõ liên tiếp thành1 lần chạy sau khi ngừng `ms` — ô tìm kiếm
  // từng render lưới + dựng options filter sau MỖI phím gõ (gõ1 từ ≈5-10 lần render).
  const debounce = (fn, ms) => {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  const State = {
    config: null,
    supabase: null,
    animes: [],
    songs: [],
    subsFiles: [],         // danh sách file .ass từ GitHub
    assQuery: '',          // từ khoá tìm kiếm file .ass
    currentAnime: null,    // anime đang xem trong modal
    currentSong: null,     // bài hát đang phát
    subtitles: [],         // mảng cue phụ đề ASS đã parse (engine)
    subsEnabled: false,
    subsTick: null,
    subsRAF: null,
    subtitleBackupInterval: null, // dự phòng khi requestAnimationFrame bị trình duyệt ngắt
    _lastCueKey: '',
    subSettings: null,     // cài đặt toàn cục phụ đề (fontSize, màu, karaoke...) -> lưu localStorage
    timeShiftMs: 0,        // dời phụ đề theo ms (Timeshift)
    subOverlayHeight: 0,   // chiều cao overlay phụ đề (dùng scaleH cho fontSize)
    subOverlayWidth: 0,    // chiều rộng overlay phụ đề (dùng autoWrap max-width)
    // Dữ liệu engine phụ đề ASS (port từ YouTube-Aegisub-Loader)
    styleSettings: {},     // { styleName: {color1,color3,fontSize,outlineWidth,blur,spacing,fontName,align,posX,posY,...} }
    playResX: 384,
    playResY: 288,
    rawAssText: '',
    lastRenderTime: 0,
    isAdmin: false,
    isLoggedIn: false,   // đã đăng nhập (thành viên hoặc admin)
    synopsisCache: new Map(), // { animeId: { original, translated } } — cache bản dịch Google để bật/tắt không gọi lại API
    linksCache: new Map(),   // { animeId: { links:[] } } — liên kết live-fetch, cache theo phiên khi mở modal
    linksBusy: new Set(),    // id đang fetch liên kết — tránh request trùng khi modal render lại
    afLinks: null,           // liên kết đang soạn trong form admin (auto-fill AniList hoặc giữ từ record cũ)
    adminEmail: '',
    nickname: '',        // tên hiển thị (nickname) của tài khoản đã đăng nhập
    myUid: '',           // user.id của tài khoản đang đăng nhập (My List)
    myUsername: '',      // username (slug ?u=) của tài khoản đang đăng nhập
    myProfile: null,     // row profiles của mình { username, display_name, is_public }
    myStates: {},        // map anime_id -> state RIÊNG của mình (điểm/trạng thái)
    viewingUser: '',     // username đang xem ở chế độ ?u= ('' = trang mặc định/admin)
    listMode: 'admin',   // chế độ lưới: 'admin' (KullAnime) | 'mine' (list mình) | 'user' (list user khác ?u=)
    listOwner: '',       // username chủ list đang xem (mine/user)
    listItems: null,     // card merge state của chủ list — nguồn lưới thay State.animes khi mine/user
    youtubeReady: false,
    ytPlayer: null,        // iframe element YouTube
    ytReady: false,        // iframe da co src youtube hop le
    ytCurrentTime: 0,      // thoi gian hien tai (duoc cap nhat tu infoDelivery hoac estimated)
    ytPlayerState: -1,     // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
    pendingPlay: null,     // bai hat cho phat khi iframe san sang
    pendingVideoId: null,  // videoId cho nap khi iframe san sang
    _ytTimeInterval: null, // interval yeu cau getCurrentTime tu YouTube
    ytVideoStartTime: 0,   // Date.now() khi video bat dau chay (duoc su dung de estimated time)
    ytVideoStartOffset: 0, // State.ytCurrentTime luc video bat dau chay
    ytDuration: 0,         // thoi luong video (giay) duoc cap nhat tu YouTube infoDelivery
    ytControlsEnabled: true, // bat/tat dieu khien mac dinh cua YouTube (controls=1/0)
    autoNext: true,        // tự động chuyển bài kế tiếp khi bài hiện tại kết thúc
    shuffle: false,        // phát ngẫu nhiên khi kết thúc / bấm next
    repeat: false,         // lặp lại 1 bài: khi hết bài thì phát lại chính bài đó
    // Rate limit comment
    lastCommentAt: 0,
    lastChatAt: 0,
    lastGithubAt: 0,      // rate limit cho GitHub API calls (list refresh + .ass fetch)
    lastRefreshAt: 0,       // mốc lần auto-check dữ liệu gần nhất (60s/lần khi mở/tải lại trang)
    refreshing: false,      // (giữ chỗ — nút 🔄 đã ẩn, init() auto-check 60s/lần)
    // Quote preview (trích dẫn chỉ đọc — User không sửa được nội dung quote)
    commentQuote: null,   // { author, text } nội dung trích dẫn được chèn vào ô bình luận
    chatQuote: null,      // { author, text } nội dung trích dẫn được chèn vào ô chat
    // Realtime (Supabase Postgres Changes)
    chatRT: null,         // channel realtime chat chung (anime_id = null)
    animeRT: null,        // channel realtime bình luận anime đang mở modal
    // Captcha hiện tại
    captcha: { a: 0, b: 0, result: 0 },
    chatCaptcha: { a: 0, b: 0, result: 0 },
    // AniList (search auto-fill abort)
    jikanAbort: null,
    // Phân trang tab Anime (thay cho nút "Xem thêm")
    animePage: 1,          // trang anime đang hiển thị
    animeRowsPerPage: 2,   // desktop ngang: số hàng fallback khi chưa đo được chiều cao card
    animePerPage: 10,      // fallback: giá trị tính được lần cuối (cột × hàng)
    animeMobilePerPage: 10, // mobile/màn dọc: ~10 anime/trang, làm tròn theo cột (10/9/12) — cho phép cuộn
    animeLastPerPage: 0,   // perPage dùng ở lần render gần nhất (đối chiếu khi resize — chống chớp chớp)
    animeRowH: 0,          // chiều cao 1 hàng card (px) đo được lần gần nhất
    animeRowsUsed: 0,      // số hàng đang dùng ở lần render gần nhất (đối chiếu sau khi đo)
    // Sắp xếp tab Anime: chế độ + chiều (desc/asc) để bấm lại nút sắp xếp đảo chiều
    animeSortMode: 'recent',   // recent (Gần đây) | release (Phát hành) | myRating (Đánh giá ♥ của tôi) | rating (Đánh giá ★ cộng đồng) | title (Tên A-Z)
    animeSortDir: 'desc',      // desc = ▼ (giảm dần), asc = ▲ (tăng dần)
    songVisible: 15,       // số bài hát render mỗi lượt
    commentAll: [],        // toàn bộ bình luận của anime đang mở
    commentPage: 1,        // trang bình luận đang hiển thị (5 bình luận/trang)
    commentPerPage: 5,     // số bình luận mỗi trang
    commentLoadedAnimeId: null, // anime_id của danh sách BL đang hiển thị (phân biệt lần đầu tải vs reload)
    replyTo: null,         // reply threading: { id, author } của bình luận cha (null = bình luận gốc)
    adminSelectedAnime: new Set(),    // IDs anime đang tick chọn (admin bulk delete)
    adminSelectedComments: new Set(), // IDs bình luận đang tick chọn (admin bulk delete)
    chatAll: [],           // toàn bộ tin chat chung
    chatVisible: 7,        // số tin chat hiển thị (mặc định 7 tin gần nhất cho đầy panel)
    chatExpanded: false,   // trạng thái mở rộng sticky chat
    // Nút "Now": lọc anime MÙA HIỆN TẠI theo thời gian bấm — lưu qua localStorage
    seasonNow: false,
    // Ngôn ngữ tên hiển thị ngoài card: 'en' (English, mặc định) | 'romaji'
    // — nút 🔄️ bên trái nút hiệu ứng nền; lưu localStorage nên F5 vẫn nhớ.
    titleLang: 'en'
  };

  /* Tên hiển thị ngoài card theo chế độ English ⇄ Romaji (nút 🔄️).
     - Chế độ 'romaji': anime nào có title_romaji (khác title sau khi trim, so sánh
       không phân biệt hoa/thường) thì lấy romaji làm tên chính; anime không có
       romaji (rỗng / trùng title) thì GIỮ NGUYÊN title.
     - Chế độ 'en' (mặc định): luôn trả title như cũ. */
  function cardDisplayTitle(a) {
    if (!a) return '';
    if (State.titleLang === 'romaji') {
      const romaji = String(a.title_romaji || '').trim();
      const base = String(a.title || '').trim();
      if (romaji && romaji.toLowerCase() !== base.toLowerCase()) return a.title_romaji;
    }
    return a.title;
  }
  // Đồng bộ giao diện nút 🔄️ (viền tím + aria-pressed/label) theo State.titleLang
  function renderTitleLangBtn() {
    const btn = $('#titleLangToggle');
    if (!btn) return;
    const isRomaji = State.titleLang === 'romaji';
    btn.classList.toggle('active', isRomaji);
    btn.setAttribute('aria-pressed', isRomaji ? 'true' : 'false');
    btn.setAttribute('aria-label', 'Đổi tên card: English ⇄ Romaji (đang: ' + (isRomaji ? 'Romaji' : 'English') + ')');
    btn.setAttribute('title', 'Đổi tên card: English ⇄ Romaji (đang: ' + (isRomaji ? 'Romaji — bấm để về English' : 'English — bấm để sang Romaji') + ')');
  }

  // Khôi phục trạng thái nút "Now" NGAY lúc khởi tạo (trước lần renderAnimeGrid đầu)
  // để người dùng quay lại vẫn thấy bộ lọc đang bật.
  // PA-A share-link: ?now=1 (hoặc true/on/yes) ép BẬT, ?now=0 (false/off/no) ép TẮT —
  // ưu tiên hơn localStorage để người mới mở link vẫn tự bật Now. Không có param
  // thì giữ hành vi cũ (đọc localStorage).
  const SEASON_NOW_KEY = 'kullanime_season_now';
  // Key lưu chế độ tên card English ⇄ Romaji (dùng ở khối khôi phục bên dưới +
  // handler nút 🔄️ trong bindEvents) — khai báo sớm để tránh lỗi TDZ.
  const TITLELANG_KEY = 'kullanime_titlelang';
  function readSeasonNowParam() {
    try {
      const v = new URLSearchParams(window.location.search || '').get('now');
      if (v == null) return null;
      const s = String(v).trim().toLowerCase();
      if (['1', 'true', 'on', 'yes'].includes(s)) return true;
      if (['0', 'false', 'off', 'no'].includes(s)) return false;
      return null;
    } catch (_e) { return null; }
  }
  // Đồng bộ ?now=1 lên URL (replaceState, không reload) để link copy/share giữ
  // trạng thái Now; tắt Now / xoá lọc thì gỡ param cho gọn.
  function syncSeasonNowURL() {
    try {
      const url = new URL(window.location.href);
      if (State.seasonNow) url.searchParams.set('now', '1');
      else url.searchParams.delete('now');
      const next = url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + (url.hash || '');
      const cur = window.location.pathname + (window.location.search || '') + (window.location.hash || '');
      if (next !== cur) window.history.replaceState(null, '', next);
    } catch (_e) { /* ignore */ }
  }
  try {
    const fromURL = readSeasonNowParam();
    if (fromURL != null) {
      State.seasonNow = fromURL;
      try { localStorage.setItem(SEASON_NOW_KEY, fromURL ? '1' : '0'); } catch (_e2) { /* ignore */ }
    } else {
      State.seasonNow = localStorage.getItem(SEASON_NOW_KEY) === '1';
    }
  } catch (_e) { /* ignore */ }

  // Khôi phục chế độ tên card (English ⇄ Romaji) NGAY lúc khởi tạo
  // (trước lần renderAnimeGrid đầu) để quay lại web vẫn thấy đúng chế độ đã chọn.
  try {
    State.titleLang = localStorage.getItem(TITLELANG_KEY) === 'romaji' ? 'romaji' : 'en';
  } catch (_e2) { /* ignore */ }

  /* ── Chống trùng anime ──
     Chỉ chặn khi title chính Y HỆT sau chuẩn hoá nhẹ
     (trim/lowercase/gộp cách; GIỮ NGUYÊN dấu). */
  function normTitleExact(s) {
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }
  // Tìm anime ĐÃ CÓ có title Y HỆT (ignoreId = bỏ qua record đang sửa).
  function findAnimeByName(names, ignoreId) {
    const want = (Array.isArray(names) ? names : []).map(normTitleExact).filter(Boolean);
    if (!want.length) return null;
    const list = State.animes || [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (ignoreId != null && ignoreId !== '' && String(a.id) === String(ignoreId)) continue;
      const known = normTitleExact(a && a.title);
      if (!known) continue;
      for (let j = 0; j < want.length; j++) {
        if (want[j] === known) return a;
      }
    }
    return null;
  }

  /* ── MY LIST (?u=username) + CHẶN HENTAI (client) ───────────────────
     - ?u=username: xem list công khai của user đó (RPC get_public_list, 1 call).
     - Không ?u=: trang mặc định = list admin như cũ.
     - Chặn 18+: lớp client (toast đẹp) + trigger SQL (lớp cuối, F12 cũng chặn).
     - AniList search đã query isAdult:false nên auto-fill sạch sẵn; hàm dưới
       chặn nốt đường thêm tay + Jikan fallback. */
  function readViewUserParam() {
    try {
      const v = new URLSearchParams(window.location.search || '').get('u');
      if (v == null) return '';
      return String(v).trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30);
    } catch (_e) { return ''; }
  }
  function myListShareURL(username) {
    try {
      const url = new URL(window.location.href);
      url.search = ''; url.hash = '';
      url.searchParams.set('u', username);
      return url.toString();
    } catch (_e) { return '?u=' + username; }
  }

  /* ── CHẾ ĐỘ LƯỚI: KullAnime (admin) ⇄ {user}Anime (list user) ──────────
     List của tôi KHÔNG mở modal riêng — đổi NGUỒN DỮ LIỆU của lưới card
     chính (State.animes ↔ State.listItems) nên bộ lọc/sắp xếp/phân trang
     hoạt động hệt như lọc list admin. */

  // Username (slug) = tên hiển thị chat/bình luận = link ?u= — một tên duy nhất.
  // Bỏ dấu tiếng Việt, chuẩn hoá về regex RLS profiles: ^[a-z0-9_]{3,30}$.
  function slugifyUsername(s) {
    return String(s || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30);
  }

  // Bấm tên tác giả (chat/bình luận) → mở list công khai ?u=username của user đó.
  // Tên hiển thị = username (slug) duy nhất nên slugify ngược lại là ra username.
  // Trả về '' khi tên không map được thành username hợp lệ (khách vãng lai, tên cũ...).
  function authorToUsername(author) {
    const slug = slugifyUsername(author);
    return slug.length >= 3 ? slug : '';
  }
  // Mở list của user từ tên tác giả: về tab Anime trước rồi gọi showListView
  // (showListView tự toast PRIVATE/NOT_FOUND/ADMIN_HOME khi list riêng tư /
  // không tồn tại / username của admin → về trang chủ).
  async function openUserListFromName(username) {
    if (!username) return false;
    try { switchTab('anime'); } catch (_e) { /* ignore */ }
    return showListView(username);
  }
  // Trang chủ mặc định khi mở web (không có ?u=): 'admin' (KullAnime) | 'mine'
  // Lưu localStorage — web static không có cột DB, setting áp dụng theo máy.
  const HOME_DEFAULT_KEY = 'kullanime_home_default_v1';
  function readHomeDefault() {
    try { return localStorage.getItem(HOME_DEFAULT_KEY) === 'mine' ? 'mine' : 'admin'; } catch (_e) { return 'admin'; }
  }
  function writeHomeDefault(v) {
    try { localStorage.setItem(HOME_DEFAULT_KEY, v === 'mine' ? 'mine' : 'admin'); } catch (_e) { /* ignore */ }
  }

  // Đồng bộ ?u= trên thanh địa chỉ: đang xem list user → ?u=username;
  // về list admin → bỏ ?u= (giữ nguyên các param khác như ?id= ?now=).
  // Link share chính là URL hiện tại → "ô search/địa chỉ trở thành userlink".
  function syncViewURL() {
    try {
      const url = new URL(window.location.href);
      if (State.viewingUser) url.searchParams.set('u', State.viewingUser);
      else url.searchParams.delete('u');
      window.history.replaceState(null, '', url.toString());
    } catch (_e) { /* ignore */ }
  }

  // Text gợi ý khi lưới trống theo chế độ hiện tại
  function updateEmptyStateText() {
    const t = document.querySelector('#animeEmpty .empty-title');
    const d = document.querySelector('#animeEmpty .empty-desc');
    if (!t || !d) return;
    if (State.listMode === 'admin') {
      t.textContent = 'Chưa có anime nào';
      d.textContent = 'Admin hãy đăng nhập và thêm anime đầu tiên nhé!';
    } else {
      t.textContent = 'List chưa có anime nào';
      d.textContent = State.listMode === 'mine'
        ? 'Bạn chưa thêm anime vào list — bấm ♥ / trạng thái trên card để thêm.'
        : 'Chủ list chưa thêm anime nào vào list này.';
    }
  }

  // Chuyển sang 1 list: username '' → list admin; còn lại → RPC get_public_list
  // (owner/admin xem được cả list riêng; khách chỉ khi public — RPC tự chặn).
  // Lỗi PRIVATE/NOT_FOUND → GIỮ NGUYÊN list hiện tại + toast.
  async function showListView(username) {
    const target = String(username || '').trim().toLowerCase();
    if (!target) {
      State.listMode = 'admin';
      State.listOwner = '';
      State.listItems = null;
      State.viewingUser = '';
      State.animePage = 1;
      updateBrand(); syncViewURL(); updateEmptyStateText();
      const s0 = $('#animeSearch'); if (s0) s0.placeholder = '🔍 Tìm tất cả...';
      renderAnimeGrid(true);
      return true;
    }
    if (!State.supabase) return false;
    try {
      const res = await State.supabase.rpc('get_public_list', { p_username: target });
      if (res.error) throw res.error;
      const d = res.data || {};
      const items = Array.isArray(d.items) ? d.items : [];
      const owner = String(d.username || target);
      const isMine = !!(State.isLoggedIn && State.myUsername && State.myUsername === owner);
      // Merge state của CHỦ list vào record đầy đủ (State.animes) → card + bộ lọc
      // (thể loại/mùa/năm/tên...) dùng chung pipeline với list admin.
      const byId = {};
      (State.animes || []).forEach((a) => { byId[String(a.id)] = a; });
      State.listItems = items.map((it) => Object.assign({}, byId[String(it.id)] || {}, {
        id: it.id,
        title: it.title, title_romaji: it.title_romaji, title_native: it.title_native,
        poster_url: it.poster_url, status: it.status, rating: it.rating,
        genres: it.genres, studio: it.studio, year: it.year, total_episodes: it.total_episodes,
        is_approved: it.is_approved,
        watched_episodes: it.watched_episodes, my_rating: it.my_rating, my_status: it.my_status,
        watch_count: it.watch_count, watch_dates: it.watch_dates, updated_at: it.updated_at,
        _owner_state: isMine ? 0 : 1
      }));
      State.listMode = isMine ? 'mine' : 'user';
      State.listOwner = owner;
      State.viewingUser = owner;
      State.animePage = 1;
      updateBrand(); syncViewURL(); updateEmptyStateText();
      const s = $('#animeSearch');
      if (s) s.placeholder = '🔍 Tìm trong list của ' + owner + '...';
      renderAnimeGrid(true);
      if (State.listMode === 'user') toast('Đang xem list của ' + owner + ' — chế độ CHỈ XEM.', 'info', 3500);
      return true;
    } catch (err) {
      const msg = String((err && err.message) || err || '');
      // ?u=username-admin → không có "list admin" riêng: về trang chủ (list admin).
      if (/ADMIN_HOME/i.test(msg)) {
        closeModal('accountModal');
        toast('Trang chủ đã là list của admin — không cần mở link riêng.', 'info', 4000);
        await showListView('');
        return true;
      }
      if (/PRIVATE/i.test(msg)) {
        toast('List của "' + target + '" đang để RIÊNG TƯ — chủ list phải bật công khai mới xem được.', 'warning', 5000);
      } else if (/NOT_FOUND/i.test(msg)) {
        toast('Không tìm thấy username "' + target + '".', 'error', 5000);
      } else {
        toast('Không tải được list: ' + msg.slice(0, 160), 'error', 5000);
      }
      return false;
    }
  }

  // Tên tab đang mở (đổi brand khi chuyển tab)
  function currentTabName() {
    const el = document.querySelector('.main-nav .nav-tab.active');
    return (el && el.dataset.tab) || 'anime';
  }
  // Brand trên header + tiêu đề tab: KullAnime / KullSong / {user}Anime
  function updateBrand(tabName) {
    const tab = tabName || currentTabName();
    if (tab !== 'anime') { paintBrand('Kull<em>Song</em>', 'KullSong'); syncBrandSwitch(); return; }
    if (State.listMode !== 'admin' && State.listOwner) {
      paintBrand(esc(State.listOwner) + '<em>Anime</em>', State.listOwner + 'Anime');
    } else {
      paintBrand('Kull<em>Anime</em>', 'KullAnime');
    }
    syncBrandSwitch();
  }
  // Nút ⇄ kế bên tên brand: ẩn khi không có gì để chuyển (khách, không ?u=)
  function syncBrandSwitch() {
    const sw = document.getElementById('brandSwitchBtn');
    if (!sw) return;
    const target = State.myUsername || State.viewingUser || '';
    sw.classList.toggle('hidden', State.listMode === 'admin' && !target);
    sw.title = State.listMode === 'admin'
      ? 'Chuyển sang ' + (target ? target + 'Anime' : 'list của tôi') + ' (⇄)'
      : 'Chuyển về KullAnime — list admin (⇄)';
  }
  function paintBrand(html, plain) {
    const brand = document.getElementById('brandName');
    if (!brand) return;
    brand.classList.remove('brand-marquee');
    brand.innerHTML = html;
    document.title = plain;
    const btn = document.getElementById('brandBtn');
    if (btn) btn.title = 'Về đầu trang + xoá toàn bộ bộ lọc';
    // Tên dài quá khung header → CẮT + chạy chữ liên tục từ trái sang phải
    requestAnimationFrame(() => {
      let over = false;
      try { over = brand.scrollWidth > brand.clientWidth + 1; } catch (_e) { /* ignore */ }
      if (!over) return;
      brand.innerHTML = '<span class="brand-track">' + html + '&nbsp;&nbsp;&nbsp;&nbsp;' + html + '&nbsp;&nbsp;&nbsp;&nbsp;</span>';
      brand.classList.add('brand-marquee');
    });
  }

  // Tìm record theo id — ưu tiên card của list đang xem (mine/user) để modal
  // chi tiết hiển thị đúng state của chủ list, fallback kho admin.
  function findGridAnime(id) {
    const sid = String(id);
    if (State.listMode !== 'admin' && State.listItems) {
      const li = State.listItems.find((x) => String(x.id) === sid);
      if (li) return li;
    }
    return State.animes.find((x) => String(x.id) === sid) || null;
  }
  // Sau khi lưu state → vá luôn card trong listItems (bộ lọc trạng thái/♥ đồng bộ)
  function syncListItemState(animeId, patch) {
    if (!State.listItems || !patch) return;
    const li = State.listItems.find((x) => String(x.id) === String(animeId));
    if (li) Object.assign(li, patch);
  }
  // Kiểm tra 18+ phía client: cờ isAdult từ AniList/Jikan + từ khóa blocklist
  // (match nguyên từ để tránh false-positive). True = BỊ CHẶN.
  const ADULT_RE = /(^|[^a-z0-9])(hentai|porn|xxx|lolicon|shotacon|ahegao|netorare|harem[ _-]?sex|adult[ _-]?video|av[ _-]?idol|18\+)([^a-z0-9]|$)/i;
  function isAdultAnime(info) {
    if (!info) return false;
    if (info.isAdult === true || info.is_adult === true) return true;
    const hay = [
      info.title, info.title_romaji, info.title_native,
      (Array.isArray(info.genres) ? info.genres.join(' ') : info.genres),
      (Array.isArray(info.title_synonyms) ? info.title_synonyms.join(' ') : ''),
      (Array.isArray(info.tags) ? info.tags.map((t) => (t && t.name) || t).join(' ') : '')
    ].join(' ');
    return ADULT_RE.test(String(hay || ''));
  }

  /* ──────────────────────────────────────────────────────
     2. TIỆN ÍCH (helpers)
     ────────────────────────────────────────────────────── */
  function toast(msg, type = 'info', duration = 3200) {
    const box = $('#toastContainer');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('hide'); setTimeout(() => el.remove(), 350); }, duration);
  }

  // Copy text vào clipboard (fallback cho trình duyệt cũ / không HTTPS).
  function copyText(s) {
    const done = () => toast('Đã copy link ✅', 'success', 2000);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(done, () => fallbackCopy(s, done));
    } else fallbackCopy(s, done);
  }
  function fallbackCopy(s, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = s; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove(); done();
    } catch (_e) { toast('Copy thất bại — bôi đen link để copy tay.', 'warning'); }
  }

  // ── Inline Confirm: hiện bubbles xác nhận nhỏ ngay tại nút cần xác nhận ──
  // Dùng cho các hành động phá huỷ (Reset All, Reset video này).
  // Returns Promise<boolean> — true nếu người dùng xác nhận.
  function inlineConfirm(anchor, msg, confirmLabel) {
    confirmLabel = confirmLabel || 'Xác nhận';
    return new Promise(function (resolve) {
      // Xoá bubble cũ nếu có
      var old = document.querySelector('.ic-confirm-bubble');
      if (old) old.remove();
      var bubble = document.createElement('div');
      bubble.className = 'ic-confirm-bubble';
      bubble.innerHTML =
        '<span class="ic-msg">' + msg + '</span>' +
        '<button type="button" class="ic-yes">✓ ' + confirmLabel + '</button>' +
        '<button type="button" class="ic-no">✗</button>';
      // Khi fullscreen: append bubble vào .video-wrap (cùng top layer với video)
      // để không bị Fullscreen API ẩn các phần tử nằm ngoài top layer.
      var fsTarget = (document.fullscreenElement || document.webkitFullscreenElement) && $('.video-wrap');
      (fsTarget || document.body).appendChild(bubble);
      // Căn vị trí ngay dưới / cạnh anchor
      var rect = anchor.getBoundingClientRect();
      var bTop = rect.bottom + window.scrollY + 6;
      var bLeft = rect.left + window.scrollX;
      // Đảm bảo bubble không tràn phải màn hình
      if (bLeft + 260 > window.innerWidth + window.scrollX) bLeft = window.innerWidth + window.scrollX - 270;
      if (bLeft < window.scrollX + 4) bLeft = window.scrollX + 4;
      bubble.style.top = bTop + 'px';
      bubble.style.left = bLeft + 'px';
      var cleaned = false;
      var cleanup = function (result) {
        if (cleaned) return;
        cleaned = true;
        bubble.remove();
        resolve(result);
      };
      bubble.querySelector('.ic-yes').onclick = function (e) { e.stopPropagation(); cleanup(true); };
      bubble.querySelector('.ic-no').onclick = function (e) { e.stopPropagation(); cleanup(false); };
      // Đóng khi click ra ngoài
      var onDown = function (e) {
        if (!bubble.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) {
          document.removeEventListener('pointerdown', onDown);
          cleanup(false);
        }
      };
      setTimeout(function () { document.addEventListener('pointerdown', onDown); }, 20);
      var onEsc = function (e) {
        if (e.key === 'Escape') { document.removeEventListener('keydown', onEsc); cleanup(false); }
      };
      document.addEventListener('keydown', onEsc);
      // Tự đóng sau 8 giây
      setTimeout(function () { cleanup(false); }, 8000);
    });
  }

  function formatDate(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (_e) { return ''; }
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const secs = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (secs < 60) return 'vừa xong';
    if (secs < 3600) return Math.floor(secs / 60) + ' phút trước';
    if (secs < 86400) return Math.floor(secs / 3600) + ' giờ trước';
    if (secs < 604800) return Math.floor(secs / 86400) + ' ngày trước';
    return formatDate(iso);
  }

  function parseYoutubeId(input) {
    if (!input) return '';
    const s = String(input).trim();
    // ID thuần 11 ký tự
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    try {
      const u = new URL(s);
      if (u.hostname.includes('youtu.be')) return u.pathname.slice(1).split('/')[0].split('?')[0];
      if (u.searchParams.has('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[1];
    } catch (_e) { /* not a url */ }
    const m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    return m ? m[1] : '';
  }

  function posterFallback(anime) {
    const initial = (anime.title || '?').trim().charAt(0).toUpperCase();
    return '<div class="poster-fallback" aria-label="Không có poster">' + esc(initial || '🎞') + '</div>';
  }
  // Fallback poster: thay <img> hỏng bằng khối poster-fallback — dùng hàm toàn cục
  // thay vì nhúng HTML thô vào onerror="..." (tránh dấu " cắt cụt attribute gây ký tự " /> dư)
  window.__posterFallback = function (img, title) {
    if (!img || !img.parentNode) return;
    const initial = String(title || '?').trim().charAt(0).toUpperCase() || '🎞';
    const div = document.createElement('div');
    div.className = 'poster-fallback';
    div.setAttribute('aria-label', 'Không có poster');
    div.textContent = initial;
    img.replaceWith(div);
  };

  function openModal(id) {
    const m = $('#' + id);
    if (!m) return;
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    // Form anime: hiện cụm nút nổi Huỷ/Lưu đáy màn hình (CSS .show, vì selector ~ không ăn ngược)
    if (id === 'animeFormModal') {
      const fab = $('#animeFormFab');
      if (fab) { fab.classList.add('show'); fab.setAttribute('aria-hidden', 'false'); }
    }
    // Luôn cuộn về đầu khi mở: .modal-overlay là vùng cuộn (overflow-y:auto) nên
    // scrollTop được giữ lại giữa các lần mở. Không reset thì mở lại form sau khi
    // lưu (đang ở cuối trang, cạnh nút "Lưu") vẫn hiện đúng chỗ cuộn cũ.
    m.scrollTop = 0;
    const inner = m.querySelector('.modal');
    if (inner) inner.scrollTop = 0;
  }
  function closeModal(id) {
    const m = $('#' + id);
    if (!m) return;
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    // Form anime: ẩn cụm nút nổi Huỷ/Lưu
    if (id === 'animeFormModal') hideAnimeFormFab();
    // Đóng modal quản trị → xoá trạng thái tick chọn hàng loạt (admin)
    if (id === 'adminModal') {
      State.adminSelectedAnime.clear();
      State.adminSelectedComments.clear();
    }
    // Đóng modal anime → hủy channel realtime bình luận anime (đỡ tốn connection)
    if (id === 'animeModal') {
      teardownAnimeCommentsRealtime();
      cancelReply(); // đưa composer về vị trí gốc nếu đang inline trong comment
    }
  }

  // Ẩn cụm nút nổi form anime (dùng chung cho Esc / click nền / closeModal lẻ)
  function hideAnimeFormFab() {
    const fab = $('#animeFormFab');
    if (fab) { fab.classList.remove('show'); fab.setAttribute('aria-hidden', 'true'); }
  }

  // Chặn cuộn nền khi mở modal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const openModals = $$('.modal-overlay.open');
      openModals.forEach((m) => {
        m.classList.remove('open');
        m.setAttribute('aria-hidden', 'true');
      });
      if (openModals.some((m) => m.id === 'animeFormModal')) hideAnimeFormFab();
      if (openModals.some((m) => m.id === 'animeModal')) {
        teardownAnimeCommentsRealtime();
        cancelReply(); // composer inline → đưa về vị trí gốc
      }
    }
  });
  $$('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) {
        overlay.classList.remove('open');
        overlay.setAttribute('aria-hidden', 'true');
        if (overlay.id === 'animeFormModal') hideAnimeFormFab();
        if (overlay.id === 'animeModal') {
          teardownAnimeCommentsRealtime();
          cancelReply(); // composer inline → đưa về vị trí gốc
        }
      }
    });
  });
  $$('.modal-close, [data-close]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = el.getAttribute('data-close') || el.closest('.modal-overlay')?.id;
      if (target) closeModal(target);
    });
  });

  function statusClass(status) {
    const s = String(status || '');
    if (/hoàn|finish|completed/i.test(s)) return 'finish';
    if (/sắp|upcoming|tba/i.test(s)) return 'upcoming';
    return '';
  }

  /* ──────────────────────────────────────────────────────
     3. RICH TEXT PARSER (BBCode + Markdown) + DOMPurify
     ────────────────────────────────────────────────────── */
  // Chuyển BBCode ([b]...[/b]) thành Markdown trước khi đưa qua marked.js
  function bbcodeToMarkdown(input) {
    let s = String(input || '');
    // Quote — giữ cấu trúc
    s = s.replace(/\[quote\]([\s\S]*?)\[\/quote\]/gi, (m, inner) => {
      return '\n> ' + inner.trim().split('\n').map((l) => l.trim()).join('\n> ') + '\n';
    });
    // Các thẻ inline
    s = s.replace(/\[b\]/gi, '**').replace(/\[\/b\]/gi, '**');
    s = s.replace(/\[i\]/gi, '*').replace(/\[\/i\]/gi, '*');
    s = s.replace(/\[u\]/gi, '<u>').replace(/\[\/u\]/gi, '</u>');
    s = s.replace(/\[s\]/gi, '~~').replace(/\[\/s\]/gi, '~~');
    s = s.replace(/\[code\]([\s\S]*?)\[\/code\]/gi, (m, inner) => {
      return '\n```\n' + inner.replace(/```/g, '').trim() + '\n```\n';
    });
    s = s.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, '[$2]($1)');
    s = s.replace(/\[url\]([^\]]+)\[\/url\]/gi, '[$1]($1)');
    s = s.replace(/\[img\]([^\]]+)\[\/img\]/gi, '![]($1)');
    s = s.replace(/\[img=([^\]]+)\]/gi, '![]($1)');
    return s;
  }

  // Fallback sanitizer khi DOMPurify CDN không tải được.
  // Chỉ cho phép một tập tag/attr an toàn, loại bỏ mọi script/event/iframe.
  const SAFE_TAGS = new Set(['a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del',
    'code', 'pre', 'blockquote', 'p', 'br', 'ul', 'ol', 'li', 'span', 'div', 'h1', 'h2', 'h3', 'h4', 'img']);
  function sanitizeHTMLFallback(html) {
    if (typeof DOMPurify !== 'undefined') {
      return DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'button', 'object', 'embed', 'script'],
        FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick', 'onmouseover'],
        ADD_ATTR: ['target', 'rel', 'class']
      });
    }
    // Không có DOMPurify (CDN lỗi) → tự làm sạch qua DOM (vẫn an toàn XSS)
    const doc = new DOMParser().parseFromString('<div id="__root">' + html + '</div>', 'text/html');
    const root = doc.getElementById('__root');
    function walk(node) {
      // Xử lý text node: yên tâm giữ nguyên
      Array.from(node.children || []).forEach((el) => {
        const tag = (el.tagName || '').toLowerCase();
        if (!SAFE_TAGS.has(tag) || /script|style|iframe|form|input|button|object|embed|link|meta/i.test(tag)) {
          // Thay thế element nguy hiểm bằng text thuần (mất tag nhưng an toàn)
          const txt = document.createTextNode(el.textContent || '');
          el.replaceWith(txt);
          return;
        }
        // Lọc attribute: chỉ giữ attr an toàn, và chỉ trên <a>/<img>
        Array.from(el.attributes || []).forEach((attr) => {
          const name = attr.name.toLowerCase();
          const isHref = name === 'href' && (tag === 'a');
          const isImg = (name === 'src' || name === 'alt') && tag === 'img';
          const isSafeCommon = ['title', 'alt'].includes(name);
          const isTargetRel = name === 'target' || name === 'rel';
          if (!(isHref || isImg || isSafeCommon || isTargetRel)) {
            el.removeAttribute(attr.name);
          }
          // Chỉ cho href/src bắt đầu bằng http(s) hoặc # , chặn javascript:
          if ((name === 'href' || name === 'src') && !/^(https?:|#|\.|\/)/i.test(String(attr.value || ''))) {
            el.removeAttribute(attr.name);
            if (name === 'href') el.textContent = '[' + (el.textContent || '') + ']';
          }
        });
        if (tag === 'a') {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
        walk(el);
      });
    }
    walk(root);
    return root.innerHTML;
  }

  // Sanitize XSS. KHÔNG BAO GIỜ render HTML chưa qua đây.
  function renderRichText(raw) {
    const md = bbcodeToMarkdown(raw || '');
    let html;
    try {
      html = marked.parse(md, { breaks: true, gfm: true });
    } catch (_e) {
      html = esc(md);
    }
    // DOMPurify triệt hạ 100% script/event handler/iframe độc hại;
    // nếu CDN DOMPurify lỗi (không tải được) thì dùng fallback an toàn thay vì crash.
    return sanitizeHTMLFallback(html);
  }

  // Tóm tắt anime: cho phép vài thẻ ĐỊNH DẠNG an toàn — <i>/<em> in nghiên, <b>/<strong>
  // in đậm, <u> gạch chân, <s>/<strike>/<del> gạch ngang, <br> xuống dòng.
  // Cách làm: escape toàn bộ trước (chặn mọi HTML thô), rồi MỞ LẠI đúng các thẻ nằm
  // trong danh sách cho phép. Nhờ vậy ghi "<i>Tensei Shitara Ken Deshita</i>" hiện đúng
  // in nghiên, mà vẫn không bao giờ render <script>, <a>, <img> hay event handler.
  const SYNOPSIS_OK_TAGS = ['i', 'em', 'b', 'strong', 'u', 's', 'strike', 'del', 'br'];
  function synopsisHTML(raw) {
    let html = esc(String(raw || ''));
    SYNOPSIS_OK_TAGS.forEach((tag) => {
      // Sau esc(), mọi thẻ đều ở dạng "&lt;i&gt;". Mở lại thành HTML THẬT "<i>"/"</i>"
      // (không phải hạ chữ thường — nếu chỉ toLowerCase thì thẻ vẫn còn dạng escaped,
      //  hiện nguyên chữ "<i>" và thẻ đóng biến mất).
      html = html
        .replace(new RegExp('&lt;' + tag + '&gt;', 'gi'), '<' + tag + '>')
        .replace(new RegExp('&lt;/' + tag + '&gt;', 'gi'), '</' + tag + '>');
    });
    return html;
  }

  // Bộ lọc từ cấm cơ bản (biến thành ***)
  const BAD_WORDS = ['fuck', 'shit', 'bitch', 'đmm', 'clmm', 'cmm', 'clgt', 'đụ', 'địt', 'lồn', 'cặc', 'buồi'];
  function filterBadWords(str) {
    let s = String(str || '');
    for (const w of BAD_WORDS) {
      const re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      s = s.replace(re, '***');
    }
    return s;
  }

  /* ──────────────────────────────────────────────────────
     4. SUPABASE KHỞI TẠO & ĐỌC DỮ LIỆU
     ────────────────────────────────────────────────────── */
  async function initSupabase() {
    State.config = await AppConfig.load();
    // Tạo client Supabase từ CDN (window.supabase)
    const sb = window.supabase && window.supabase.createClient
      ? window.supabase.createClient(State.config.SUPABASE_URL, State.config.SUPABASE_ANON_KEY, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
          realtime: { params: { eventsPerSecond: 10 } } // Postgres Changes: nhận sự kiện INSERT/DELETE comments
        })
      : null;
    if (!sb) {
      toast('Không tải được Supabase client. Kiểm tra kết nối CDN.', 'error', 5000);
      return null;
    }
    State.supabase = sb;
    return sb;
  }

  // Tên hiển thị của khách (chưa đăng nhập) — lưu localStorage để lần sau vào lại,
  // chat/bình luận cũ của họ vẫn được nhận diện là "tin của mình" (bong bóng căn phải)
  const GUEST_NAME_KEY = 'kullanime_guest_name_v1';

  function readGuestName() {
    try { return (localStorage.getItem(GUEST_NAME_KEY) || '').trim(); } catch (_e) { return ''; }
  }
  function saveGuestName(name) {
    try { localStorage.setItem(GUEST_NAME_KEY, String(name || '').trim().slice(0, 60)); } catch (_e) { /* ignore */ }
  }

  async function refreshAuthState() {
    if (!State.supabase) return;
    const { data } = await State.supabase.auth.getSession();
    const session = data && data.session;
    State.isLoggedIn = !!session;
    State.adminEmail = session && session.user ? session.user.email : '';
    State.nickname = '';
    if (session && session.user) {
      const nm = (session.user.user_metadata || {}).nickname;
      State.nickname = (nm && String(nm).trim()) || (session.user.email || '').split('@')[0] || '';
    }
    applyAuthState();
    if (session) {
      const { data: uData, error: uErr } = await State.supabase.auth.getUser();
      if (!uErr && uData && uData.user) {
        const meta = uData.user.app_metadata || {};
        State.isAdmin = meta.is_admin === 'true' || meta.is_admin === true;
        const nm2 = (uData.user.user_metadata || {}).nickname;
        if (nm2 && String(nm2).trim()) State.nickname = String(nm2).trim();
        if (!nm2 && State.adminEmail) State.nickname = State.adminEmail.split('@')[0] || State.nickname;
        applyAuthState();
      }
    }
  }

  // Đồng bộ giao diện theo trạng thái đăng nhập (nút header + composer + brand⇄)
  function applyAuthState() {
    updateLoginUI();
    updateAuthUI();
    updateBrand(); // cập nhật nút ⇄ (login/logout đổi username để chuyển list)
  }

  /* ── MY LIST: profile + states RIÊNG của tài khoản đang login ──────────
     Gọi sau refreshAuthState()/handleLogin: nạp profiles row + toàn bộ
     user_anime_states của mình vào State (1 + 1 query, vài KB với 5 user). */
  async function loadMyListData() {
    State.myUid = ''; State.myUsername = ''; State.myProfile = null; State.myStates = {};
    if (!State.supabase) return;
    try {
      // NGUỒN SỰ THẬT = session (không dựa State.isLoggedIn — biến này có thể
      // chưa được refreshAuthState gán khi init chưa await → trước đây reload
      // web bị rỗng username/profile do race condition).
      const { data: sess } = await State.supabase.auth.getSession();
      const uid = sess && sess.session && sess.session.user ? sess.session.user.id : '';
      if (!uid) return;
      State.myUid = uid;
      const { data: prof } = await State.supabase
        .from('profiles').select('username,display_name,is_public').eq('user_id', uid).maybeSingle();
      if (prof) {
        State.myProfile = prof;
        State.myUsername = prof.username || '';
        // MỘT TÊN DUY NHẤT: tên hiển thị (chat/bình luận) = username/link list
        const unified = String(prof.display_name || prof.username || '').trim();
        if (unified && unified !== State.nickname) {
          State.nickname = unified;
          applyAuthState();
        }
      }
      // ADMIN: nguồn sự thật là cột trên bảng animes — KHÔNG nạp user_anime_states
      // (tránh row cũ đè giá trị mới sau F5; xem myViewOf). Giữ myStates rỗng.
      if (State.isAdmin) return;
      const { data: states } = await State.supabase
        .from('user_anime_states').select('*').eq('user_id', uid);
      const map = {};
      (states || []).forEach((s) => { map[String(s.anime_id)] = s; });
      State.myStates = map;
    } catch (_e) { /* chưa chạy migration → bỏ qua, trang mặc định vẫn chạy */ }
  }
  // Điểm/trạng thái HIỂN THỊ của 1 anime: ưu tiên state riêng của mình (đã login),
  // fallback về cột chung trên record (trang mặc định/admin chưa migrate).
  function myViewOf(a) {
    // Đang xem list của USER KHÁC (chế độ ?u=) → hiển thị state của CHỦ list,
    // không dùng state của mình (kể cả khi mình đã đăng nhập).
    if (a && a._owner_state && State.listMode === 'user') {
      return {
        my_rating: a.my_rating, my_status: a.my_status,
        watched_episodes: a.watched_episodes, watch_count: a.watch_count,
        watch_dates: a.watch_dates
      };
    }
    const st = a && State.myStates ? State.myStates[String(a.id)] : null;
    // ADMIN: nguồn sự thật là cột trên bảng animes (kho chung) — nhánh admin của
    // saveMyTracker chỉ ghi bảng animes, KHÔNG upsert user_anime_states nên row
    // states của admin có thể CŨ → bỏ qua để F5 không "nhảy về cũ" sau ~1s.
    // (Member vẫn ưu tiên states riêng — không ảnh hưởng.)
    if (State.isAdmin && State.listMode !== 'user') return a;
    if (st) return {
      my_rating: st.my_rating, my_status: st.my_status,
      watched_episodes: st.watched_episodes, watch_count: st.watch_count,
      watch_dates: st.watch_dates
    };
    return a;
  }
  // Lưu điểm/trạng thái của MÌNH cho 1 anime (upsert state riêng — không đụng kho chung).
  async function saveMyState(animeId, patch) {
    if (!State.supabase || !State.isLoggedIn || !State.myUid) {
      toast('Đăng nhập để chấm điểm / lưu trạng thái.', 'warning');
      return null;
    }
    const row = Object.assign({ user_id: State.myUid, anime_id: animeId }, patch || {});
    const { data, error } = await State.supabase
      .from('user_anime_states').upsert(row, { onConflict: 'user_id,anime_id' }).select().maybeSingle();
    if (error) { toast('Không lưu được: ' + error.message, 'error', 5000); return null; }
    if (data) State.myStates[String(animeId)] = data;
    return data;
  }

  // Ẩn/hiện ô tên hiển thị + captcha trong composer theo trạng thái đăng nhập
  function updateAuthUI() {
    const loggedIn = State.isLoggedIn;
    const name = State.nickname || (State.adminEmail ? State.adminEmail.split('@')[0] : '') || 'Thành viên';
    ['comment', 'chat'].forEach((pfx) => {
      const authorEl = $('#' + pfx + 'Author');
      const captchaWrap = $('#' + pfx + 'CaptchaWrap');
      const authLine = $('#' + pfx + 'AuthName');
      const authVal = $('#' + pfx + 'AuthNameVal');
      if (authorEl) authorEl.classList.toggle('hidden', loggedIn);
      if (captchaWrap) captchaWrap.classList.toggle('hidden', loggedIn);
      if (authLine) authLine.classList.toggle('hidden', !loggedIn);
      if (authVal) authVal.textContent = name;
    });
    // Khách: tự điền lại tên đã dùng lần trước (nếu ô còn trống) để tin cũ
    // của họ tiếp tục hiển thị như "tin của mình"
    if (!loggedIn) {
      const saved = readGuestName();
      if (saved) {
        ['comment', 'chat'].forEach((pfx) => {
          const authorEl = $('#' + pfx + 'Author');
          if (authorEl && !String(authorEl.value || '').trim()) authorEl.value = saved;
        });
      }
    }
  }

  // ── DELTA-INCREMENTAL SYNC ("chỉ tải phần mới") ──────────────────────
  // Mỗi lần mở web: hỏi server đúng 1 câu "có gì mới?" qua RPC get_data_versions()
  // (~0.5KB) → bằng nhau thì 0 byte dữ liệu; lệch thì chỉ fetch record đổi sau mốc
  // cache (updated_at, trừ hao đồng hồ 5s) rồi merge vào danh sách cũ.
  // 1000 hay 5000 anime đều như nhau — tổng số record không ảnh hưởng tốc độ mở web.
  const DELTA_SKEW_MS = 5000; // trừ hao lệch đồng hồ client/server ở ranh giới mốc
  // Mốc version server trả về có thể là ISO string hoặc ms — chuẩn hoá về ms.
  function versionToMs(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    const t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }
  // Tải delta anime đổi sau mốc sinceMs (server so theo updated_at). Trả về mảng
  // record FULL (SELECT * như cũ) để merge thẳng vào State.animes — không tách
  // cột nhẹ vì search haystack + admin list/sort đều đọc đủ trường trên record.
  async function fetchAnimeDelta(sinceMs) {
    const sinceISO = new Date(Math.max(0, sinceMs - DELTA_SKEW_MS)).toISOString();
    const { data, error } = await State.supabase
      .from('animes')
      .select('*')
      .gt('updated_at', sinceISO)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }
  // Tải delta songs đổi sau mốc sinceMs (bảng nhỏ, delta càng rẻ).
  async function fetchSongDelta(sinceMs) {
    const sinceISO = new Date(Math.max(0, sinceMs - DELTA_SKEW_MS)).toISOString();
    const { data, error } = await State.supabase
      .from('songs')
      .select('*')
      .gt('updated_at', sinceISO)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  }
  // Gộp delta vào danh sách cache: upsert theo id (mới → thêm, sửa → ghi đè),
  // rồi sắp lại đúng thứ tự hiển thị (created_at DESC như loadAnimes gốc).
  // Trả về số record THỰC SỰ mới (id chưa từng có) để toast "có N anime mới".
  function mergeAnimeDelta(cached, delta) {
    const map = new Map();
    (Array.isArray(cached) ? cached : []).forEach((a) => { if (a && a.id != null) map.set(String(a.id), a); });
    let added = 0;
    (Array.isArray(delta) ? delta : []).forEach((d) => {
      if (!d || d.id == null) return;
      if (!map.has(String(d.id))) added++;
      map.set(String(d.id), d);
    });
    const merged = Array.from(map.values());
    merged.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    return { list: merged, added: added };
  }
  // Gộp delta songs: upsert theo id, giữ thứ tự sort_order → created_at như gốc.
  function mergeSongDelta(cached, delta) {
    const map = new Map();
    (Array.isArray(cached) ? cached : []).forEach((s) => { if (s && s.id != null) map.set(String(s.id), s); });
    let added = 0;
    (Array.isArray(delta) ? delta : []).forEach((d) => {
      if (!d || d.id == null) return;
      if (!map.has(String(d.id))) added++;
      map.set(String(d.id), d);
    });
    const merged = Array.from(map.values());
    merged.sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)
      || (new Date(a.created_at || 0) - new Date(b.created_at || 0)));
    return { list: merged, added: added };
  }
  // Đồng bộ incremental 1 bảng (animes/songs) khi mở web:
  // version bằng mốc cache → return { fresh:true } (0 byte dữ liệu);
  // version lệch → tải delta → merge → persist cache → return { fresh:false, added }.
  // Phát hiện XOÁ record: delta theo updated_at không thấy row đã xóa → so tổng
  // count server vs cache: lệch thì fetch FULL 1 lần (xóa là hiếm nên chấp nhận).
  // RPC lỗi (DB chưa chạy khối SQL nâng cấp) → throw để caller fallback fetch full.
  async function syncTableIncremental(kind) {
    const isAnime = kind === 'animes';
    const cache = readPubDataCache() || { animes: [], songs: [], chatAll: [] };
    const cachedList = isAnime ? (cache.animes || []) : (cache.songs || []);
    const lastTs = isAnime ? (cache.animeUpdated || 0) : (cache.songUpdated || 0);
    const versions = await fetchDataVersions();
    const v = versions[kind] || {};
    const serverTs = versionToMs(v.last_updated != null ? v.last_updated : v);
    // Chưa có mốc cache (máy mới/xóa cache) → caller sẽ fetch full, không làm gì ở đây.
    if (!lastTs || !cachedList.length) return { fresh: false, coldStart: true };
    if (serverTs && serverTs <= lastTs) return { fresh: true, added: 0 };
    // Có xóa record? (count server < số đang giữ → có row biến mất khỏi DB)
    if (v.total_count != null && Number(v.total_count) < cachedList.length) {
      return { fresh: false, deleted: true };
    }
    const delta = isAnime ? await fetchAnimeDelta(lastTs) : await fetchSongDelta(lastTs);
    if (!delta.length) {
      // Version lệch nhưng không có record nào đổi (vd chỉ xóa record mà count
      // không phát hiện do trùng thêm/xóa) → đồng bộ mốc, tránh hỏi lại lần sau.
      persistPubCachePart(isAnime ? 'animes' : 'songs', cachedList, Math.max(computeMaxUpdated(cachedList), serverTs || Date.now()));
      return { fresh: true, added: 0 };
    }
    const merged = isAnime ? mergeAnimeDelta(cachedList, delta) : mergeSongDelta(cachedList, delta);
    persistPubCachePart(isAnime ? 'animes' : 'songs', merged.list, computeMaxUpdated(merged.list));
    return { fresh: false, added: merged.added };
  }

  async function loadAnimes() {
    if (!State.supabase) return;
    // Luôn fetch mới từ Supabase (mỗi lần vào web là tải dữ liệu mới nhất)
    // Chỉ nháy dòng "đang tải" khi lưới còn trống — đã có dữ liệu hiển thị thì
    // không hiện overlay (tránh "chớp" vô ích khi sync xong).
    const hadData = (State.animes || []).length > 0;
    if (!hadData) {
      $('#animeLoading').classList.remove('hidden');
      $('#animeEmpty').classList.add('hidden');
    }
    const { data, error } = await State.supabase
      .from('animes')
      .select('*')
      .order('created_at', { ascending: false });
    if (!hadData) $('#animeLoading').classList.add('hidden');
    if (error) {
      console.error('Lỗi đọc animes:', error);
      toast('Không tải được danh sách anime: ' + error.message, 'error', 5000);
      return;
    }
    const next = data || [];
    // Dữ liệu không đổi (cùng số lượng + cùng mốc updated_at) → KHÔNG vẽ lại:
    // vẽ lại chạy lại cardIn = cả lưới chớp dù chẳng có gì mới.
    if (hadData && next.length === State.animes.length
      && computeMaxUpdated(next) === computeMaxUpdated(State.animes)) return;
    State.animes = next;
    // Ghi cache full để lần mở web sau đồng bộ incremental theo mốc này
    // (localStorage đầy ~5MB thì bỏ qua — lần sau fetch full lại, không crash).
    try { persistPubCachePart('animes', State.animes, computeMaxUpdated(State.animes)); } catch (_e) {}
    renderAnimeGrid(hadData); // lưới đã có dữ liệu → quiet (no-anim, không chớp)
  }

  async function loadSongs() {
    if (!State.supabase) return;
    const loading = $('#songLoading');
    // Chỉ nháy dòng "đang tải" khi danh sách còn trống (chống chớp khi sync lại).
    const hadData = (State.songs || []).length > 0;
    if (!hadData && loading) loading.classList.remove('hidden');
    const empty = $('#songEmpty');
    if (!hadData && empty) empty.classList.add('hidden');
    const { data, error } = await State.supabase
      .from('songs')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (!hadData && loading) loading.classList.add('hidden');
    if (error) {
      console.error('Lỗi đọc songs:', error);
      toast('Không tải được danh sách nhạc: ' + error.message, 'error', 5000);
      return;
    }
    const next = data || [];
    // Không đổi → không vẽ lại (chống chớp vô ích).
    if (hadData && next.length === State.songs.length
      && computeMaxUpdated(next) === computeMaxUpdated(State.songs)) return;
    State.songs = next;
    try { persistPubCachePart('songs', State.songs, computeMaxUpdated(State.songs)); } catch (_e) {}
    renderSongList();
  }



  /* ──────────────────────────────────────────────────────
     4b. CACHE DỮ LIỆU CÔNG KHAI (animes/songs/chat)
     Giảm request Supabase (chống DDoS/quota) + nút "Tải lại" thông minh.
     ────────────────────────────────────────────────────── */
  const PUB_DATA_CACHE_KEY = 'kullanime_pub_data_v1';
  const PUB_DATA_CACHE_TTL = 24 * 60 * 60 * 1000; // 24h

  // Đọc cache tổng hợp (animes, songs, chatAll + dấu thời gian từng phần)
  function readPubDataCache() {
    try {
      const raw = localStorage.getItem(PUB_DATA_CACHE_KEY);
      if (!raw) return null;
      const c = JSON.parse(raw);
      if (!c || !Array.isArray(c.animes) || !Array.isArray(c.songs)) return null;
      return c;
    } catch (_e) { return null; }
  }

  // Ghi 1 phần (animes/songs/chat) vào cache tổng hợp, giữ nguyên phần khác
  function persistPubCachePart(kind, list, lastUpdated) {
    const cur = readPubDataCache() || { animes: [], songs: [], chatAll: [] };
    if (kind === 'animes') { cur.animes = list; cur.animeUpdated = lastUpdated || cur.animeUpdated || Date.now(); }
    else if (kind === 'songs') { cur.songs = list; cur.songUpdated = lastUpdated || cur.songUpdated || Date.now(); }
    else if (kind === 'chat') { cur.chatAll = list; cur.chatUpdated = lastUpdated || cur.chatUpdated || Date.now(); }
    // Luôn cập nhật savedAt để cache được coi là "đã làm mới"
    cur.savedAt = Date.now();
    try {
      localStorage.setItem(PUB_DATA_CACHE_KEY, JSON.stringify(cur));
    } catch (_e) { /* quota — bỏ qua */ }
  }

  function isPubCacheFresh(c) {
    return !!c && (Date.now() - (c.savedAt || 0)) < PUB_DATA_CACHE_TTL;
  }

  function clearPubDataCache() {
    try { localStorage.removeItem(PUB_DATA_CACHE_KEY); } catch (_e) { /* ignore */ }
  }

  // Lấy timestamp updated_at lớn nhất trong danh sách (dùng làm mốc so sánh version)
  function computeMaxUpdated(list) {
    let max = 0;
    (Array.isArray(list) ? list : []).forEach((row) => {
      const t = row && row.updated_at ? Date.parse(row.updated_at) : 0;
      if (t > max) max = t;
    });
    return max || Date.now();
  }

  // Gọi RPC get_data_versions() — 1 request nhẹ trả về timestamp mới nhất từng bảng
  // (+ total_count mỗi bảng nếu DB đã chạy khối SQL nâng cấp — dùng phát hiện xóa).
  // Giữ nguyên cả object row (không rút gọn về timestamp) để sync incremental đọc thêm count.
  async function fetchDataVersions() {
    const { data, error } = await State.supabase.rpc('get_data_versions');
    if (error) throw error;
    const map = {};
    (data || []).forEach((r) => {
      if (!r || r.entity == null) return;
      map[r.entity] = r;
    });
    return map;
  }

  // ── Auto-check 60s/lần khi mở/tải lại trang (nút 🔄 đã ẩn) ─────────────
  // Mỗi lần vào web: render cache trước (0 request) → nếu lần check gần nhất
  // (kullanime_refresh_at) chưa quá 60s thì DÙNG CACHE, 0 request Supabase nào;
  // quá 60s (hoặc máy mới/mất cache) mới gọi version-check RPC ~0.5KB + delta.
  // F12 xóa key vẫn bypass được (bản chất frontend) — nhưng mỗi bypass cũng chỉ
  // tốn 1 RPC ~0.5KB. Chống tuyệt đối phải làm ở server (plan trả phí).
  const REFRESH_COOLDOWN_MS = 60 * 1000;
  const REFRESH_AT_KEY = 'kullanime_refresh_at';
  function readRefreshAt() {
    try {
      const raw = parseInt(localStorage.getItem(REFRESH_AT_KEY) || '0', 10);
      return isNaN(raw) ? 0 : raw;
    } catch (_e) { return State.lastRefreshAt || 0; }
  }
  // Ghi mốc lần auto-check hợp lệ (memory + localStorage). Silent: không toast,
  // không vẽ nút (nút đã ẩn) — mở web phải êm, chỉ báo khi thực sự có dữ liệu mới.
  function stampRefreshAtSilent() {
    State.lastRefreshAt = Date.now();
    try { localStorage.setItem(REFRESH_AT_KEY, String(State.lastRefreshAt)); } catch (_e) { /* ignore */ }
  }
  // Có được phép auto-check không? Lần đầu/mất cache → luôn cho (tránh trắng trang).
  // Còn lại: cách lần check trước >= 60s mới cho; trong 60s → dùng cache, 0 request.
  function shouldAutoSync(hasData) {
    if (!hasData) return true;
    return (Date.now() - readRefreshAt()) >= REFRESH_COOLDOWN_MS;
  }
  // (Nút 🔄 đã ẩn — không còn đường bấm tay. Lõi đồng bộ duy nhất là
  // syncTableIncrementalSafe bên dưới, được init() gọi auto-check 60s/lần.)
  // Bọc syncTableIncremental: sync xong thì nạp kết quả vào State + render.
  // Trả về 'ok' (đã nạp State/render xong, KHÔNG cần fetch full),
  // 'full' (cần fetch full: cold-start / phát hiện xóa), 'error' (RPC lỗi → caller fallback).
  async function syncTableIncrementalSafe(kind, quiet) {
    const isAnime = kind === 'animes';
    try {
      const r = await syncTableIncremental(kind);
      if (r.coldStart || r.deleted) return 'full';
      const cache = readPubDataCache() || {};
      if (isAnime) {
        State.animes = cache.animes || State.animes || [];
        try { persistPubCachePart('animes', State.animes, computeMaxUpdated(State.animes)); } catch (_e) {}
        // fresh = server KHÔNG có gì mới → KHÔNG vẽ lại (vẽ lại = cardIn chạy
        // lần nữa = lưới "chớp" sau vài giây dù dữ liệu không đổi).
        // Có delta mới → vẽ quiet (no-anim) để cập nhật tại chỗ, không nhấp nháy.
        if (!r.fresh) renderAnimeGrid(true);
        if (!quiet && !r.fresh && r.added > 0) toast('✨ Có ' + r.added + ' anime mới/cập nhật.', 'success', 3000);
      } else {
        State.songs = cache.songs || State.songs || [];
        try { persistPubCachePart('songs', State.songs, computeMaxUpdated(State.songs)); } catch (_e) {}
        if (!r.fresh) renderSongList();
        if (!quiet && !r.fresh && r.added > 0) toast('🎵 Có ' + r.added + ' bài hát mới/cập nhật.', 'success', 3000);
      }
      return { added: r.added || 0 };
    } catch (err) {
      console.warn('sync incremental ' + kind + ' lỗi:', err);
      return 'error';
    }
  }


  /* ──────────────────────────────────────────────────────
     5. GITHUB: TỰ ĐỘNG LẤY DANH SÁCH FILE .ass (NHIỀU REPO + CACHE)
     ────────────────────────────────────────────────────── */
  const ASS_REPOS_KEY = 'kullanime_ass_repos_v1';

  function readAssRepos() {
    try {
      const raw = localStorage.getItem(ASS_REPOS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_e) { return []; }
  }
  function writeAssRepos(list) {
    try { localStorage.setItem(ASS_REPOS_KEY, JSON.stringify(list)); } catch (_e) { /* quota */ }
  }

  /* ── ASS List Cache (danh sách file .ass từ GitHub — lưu tạm vĩnh viễn) ── */
  const ASS_LIST_CACHE_KEY = 'kullanime_ass_list_cache_v1';
  const ASS_LIST_CACHE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 ngày (dùng làm reference, cache vĩnh viễn cho đến khi admin refresh)

  function readAssListCache() {
    try {
      const raw = localStorage.getItem(ASS_LIST_CACHE_KEY);
      if (!raw) return null;
      const c = JSON.parse(raw);
      return (c && Array.isArray(c.files)) ? c : null;
    } catch (_e) { return null; }
  }
  function writeAssListCache(files) {
    try {
      localStorage.setItem(ASS_LIST_CACHE_KEY, JSON.stringify({ files: files, savedAt: Date.now() }));
    } catch (_e) { /* quota — bỏ qua */ }
  }
  function clearAssListCache() {
    try { localStorage.removeItem(ASS_LIST_CACHE_KEY); } catch (_e) { /* ignore */ }
  }

  // Rate limit cho GitHub network calls: 45s cooldown (giống pattern chat)
  function enforceGithubRateLimit() {
    const now = Date.now();
    const diff = now - State.lastGithubAt;
    if (diff < 45000) {
      const remain = Math.ceil((45000 - diff) / 1000);
      return { ok: false, remain: remain };
    }
    return { ok: true };
  }
  function parseAssRepo(url) {
    let owner = '', repo = '', branch = 'main', path = 'subs';
    try {
      const m = String(url || '').match(/github\.com\/([^/]+)\/([^/\s?#]+)/i);
      if (m) { owner = m[1]; repo = m[2].replace(/\.git$/, ''); }
      const treeM = String(url || '').match(/\/tree\/([^/\s?#]+)(\/[\s\S]*)?$/);
      if (treeM) {
        branch = treeM[1];
        if (treeM[2]) path = treeM[2].replace(/^\/+|\/+$/g, '') || path;
      }
    } catch (_e) { /* ignore */ }
    return { owner: owner, repo: repo, branch: branch, path: path };
  }
  function listUrlFor(repo) {
    return 'https://api.github.com/repos/' + repo.owner + '/' + repo.repo +
      '/contents/' + repo.path + '?ref=' + repo.branch;
  }
  function getAssRepoList() {
    const list = [];
    if (State.config && State.config.GITHUB_SUBS_OWNER) {
      list.push({ owner: State.config.GITHUB_SUBS_OWNER, repo: State.config.GITHUB_SUBS_REPO, branch: State.config.GITHUB_SUBS_BRANCH, path: State.config.GITHUB_SUBS_PATH });
    }
    readAssRepos().forEach((r) => {
      const p = parseAssRepo(typeof r === 'string' ? r : r.url);
      if (p.owner && p.repo) list.push(p);
    });
    return list;
  }
  async function fetchRepoAssFiles(repo) {
    const res = await fetch(listUrlFor(repo), { headers: { 'Accept': 'application/vnd.github+json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' (' + repo.owner + '/' + repo.repo + ')');
    const data = await res.json();
    return (Array.isArray(data) ? data : [])
      .filter((f) => f.type === 'file' && /\.ass$/i.test(f.name))
      .map((f) => ({ name: f.name, path: f.path, download_url: f.download_url, size: f.size }));
  }
  async function fetchSubsFiles(forceRefresh) {
    if (!State.config) return;
    const statusEl = $('#assStatus');
    const repos = getAssRepoList();
    const cached = readAssListCache();

    // 1) Cache-first: danh sách đã cache + không ép refresh → KHÔNG gọi GitHub API
    if (!forceRefresh && cached) {
      const seen = {};
      State.subsFiles = cached.files.filter((f) => {
        if (seen[f.name]) return false;
        seen[f.name] = true;
        return true;
      });
      mergeAssCacheIntoSubs();
      renderAssCacheList();
      renderAssStatus();
      return;
    }

    // 2) Ép refresh (admin bấm ⟳) nhưng đang bị rate limit → giữ cache cũ, báo chờ
    const rl = enforceGithubRateLimit();
    if (!rl.ok) {
      const seen = {};
      State.subsFiles = (cached && cached.files.length)
        ? cached.files.filter((f) => {
            if (seen[f.name]) return false;
            seen[f.name] = true;
            return true;
          })
        : [];
      mergeAssCacheIntoSubs();
      renderAssCacheList();
      renderAssStatus();
      toast('⏳ GitHub đang giới hạn — chờ ' + rl.remain + 's nữa để cập nhật danh sách.', 'warning', 4000);
      return;
    }

    try {
      State.lastGithubAt = Date.now();
      statusEl.textContent = 'Đang kết nối Github (' + repos.length + ' repo)...';
      const results = await Promise.allSettled(repos.map(fetchRepoAssFiles));
      let list = [];
      results.forEach((r) => { if (r.status === 'fulfilled') list = list.concat(r.value); });
      const seen = {};
      State.subsFiles = list.filter((f) => {
        if (seen[f.name]) return false;
        seen[f.name] = true;
        return true;
      });
      // Lưu danh sách vào cache — admin phải bấm "⟳ Cập nhật" để lấy bản mới hơn
      writeAssListCache(State.subsFiles);
      mergeAssCacheIntoSubs();
      renderAssCacheList();
      renderAssStatus();
    } catch (err) {
      console.warn('Lỗi fetch subs:', err.message);
      // Fallback: có cache cũ thì hiển thị cache
      if (cached && cached.files.length) {
        const seen = {};
        State.subsFiles = cached.files.filter((f) => {
          if (seen[f.name]) return false;
          seen[f.name] = true;
          return true;
        });
        mergeAssCacheIntoSubs();
        renderAssCacheList();
        if (statusEl) statusEl.textContent = '⚠️ Lỗi GitHub — hiển thị danh sách cache cũ.';
        renderAssStatus();
        return;
      }
      State.subsFiles = [];
      mergeAssCacheIntoSubs();
      renderAssCacheList();
      if (statusEl) statusEl.textContent = '⚠️ Không tải được kho phụ đề GitHub.';
      renderAssStatus();
    }
  }
  function renderAssRepoList() {
    const listEl = $('#assRepoList');
    if (!listEl) return;
    const repos = readAssRepos();
    if (repos.length === 0) {
      listEl.innerHTML = '<p style="color:var(--text-faint);font-size:12px">Chưa có repo phụ thêm. Repo mặc định (config) luôn được nạp.</p>';
      return;
    }
    listEl.innerHTML = repos.map((r, i) => {
      const url = typeof r === 'string' ? r : (r.url || '');
      const p = parseAssRepo(url);
      const display = p.owner && p.repo ? (p.owner + '/' + p.repo) : url;
      return (
        '<div class="repo-item" data-idx="' + i + '">' +
          '<span class="repo-url" title="' + esc(url) + '">' + esc(display) + '</span>' +
          '<span class="repo-meta">' + esc(p.branch || '') + (p.path ? '/' + esc(p.path) : '') + '</span>' +
          '<button class="mini-btn danger" data-rp="del" data-idx="' + i + '">🗑</button>' +
        '</div>'
      );
    }).join('');
  }

  // Điền ô ID + Tiêu đề từ cache entry (khi click ▶ / click row trong danh sách cache)
  function _populateIdTitleFromCache(name) {
    const entry = readAssCache()[name];
    const idEl = $('#assCacheId');
    const titleEl = $('#assCacheTitle');
    if (entry && entry.videoId && idEl) idEl.value = entry.videoId;
    else if (idEl) idEl.value = parseAssYoutubeId(name);
    if (entry && entry.title && titleEl) titleEl.value = entry.title;
    else if (titleEl) titleEl.value = stripAssTitle(name);
  }

  function renderAssCacheList(query) {
    const list = $('#assCacheList');
    if (!list) return;
    const cache = readAssCache();
    const q = (query || '').trim().toLowerCase();
    // Chỉ hiển thị video do user tạo (có metadata videoId), KHÔNG hiển thị file cache từ GitHub
    // Sắp xếp mới nhất lên đầu (addedAt giảm dần)
    let names = Object.keys(cache)
      .filter((n) => cache[n] && cache[n].videoId !== undefined)
      .sort((a, b) => (cache[b].addedAt || 0) - (cache[a].addedAt || 0));
    if (q) names = names.filter((n) => n.toLowerCase().includes(q));
    if (names.length === 0) {
      list.innerHTML = '<div class="ass-cache-empty">Chưa có video nào. Chọn file .ass + paste link YouTube rồi nhấn ▶.</div>';
      return;
    }
    list.innerHTML = names.map((name) => {
      const yid = parseAssYoutubeId(name);
      const title = stripAssTitle(name);
      const isActive = State.currentSong && String(State.currentSong.id) === 'ass:' + name;
      const cls = 'ass-cache-row' + (isActive ? ' active' : '');
      const thumb = yid
        ? '<span class="ass-file-thumb"><img src="https://i.ytimg.com/vi/' + yid + '/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest(\'.ass-file-thumb\').classList.add(\'no-img\')" /><span class="ass-thumb-dur">▶</span></span>'
        : '';
      return (
        '<div class="' + cls + '" data-cache-ass="' + esc(name) + '">' +
          thumb +
          '<span class="ass-file-name" title="' + esc(name) + '">' + esc(title || name) + '</span>' +
          '<span class="ass-cache-actions">' +
            '<button class="cc-play" title="Phát video này" data-cact="play">▶</button>' +
            '<button class="cc-dl" title="Tải ngược file .ass về máy">⬇</button>' +
            '<button class="danger" data-cact="del" title="Xóa khỏi cache">🗑</button>' +
          '</span>' +
        '</div>'
      );
    }).join('');
  }

  // Tải ngược file .ass về máy — tên file dùng giá trị hiện tại ở ô ID + Tiêu đề
  function downloadCachedAss(name) {
    const entry = readAssCache()[name];
    if (!entry || !entry.text) return;
    // Lấy ID + Tiêu đề hiện tại từ ô nhập để đặt tên file
    const idEl = $('#assCacheId');
    const titleEl = $('#assCacheTitle');
    const curId = (idEl && idEl.value) ? idEl.value.trim() : '';
    const curTitle = (titleEl && titleEl.value) ? titleEl.value.trim() : '';
    let fileName = name; // fallback: tên gốc trong cache
    if (curId || curTitle) {
      fileName = buildAssCacheFileName(curId || entry.videoId || '', curTitle || entry.title || '');
    }
    const blob = new Blob([entry.text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    toast('Đã tải về: ' + fileName, 'success', 2400);
  }

  // Lưu file .ass vừa upload — CHỈ lưu tạm vào State, KHÔNG ghi cache ngay
  // Cache chỉ được ghi khi người dùng bấm ▶
  function addAssFileToCache(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      // Lưu tạm vào State — ▶ sẽ xử lý ghi cache + phát
      State._pendingAssText = text;
      State._pendingAssFileName = file.name || 'untitled.ass';
      // Hiển thị tên file vừa chọn vào ô tìm tên file .ass
      const searchInput = $('#assCacheSearch');
      if (searchInput) {
        searchInput.value = State._pendingAssFileName;
        searchInput.focus();
        // Trigger input để cập nhật dropdown + danh sách cache
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      toast('Đã chọn file "' + (file.name || 'sub.ass') + '" — bấm ▶ để phát.', 'success', 2000);
    };
    reader.onerror = () => toast('Không đọc được file.', 'error');
    reader.readAsText(file);
  }

  function deleteAssCache(name) {
    const cache = readAssCache();
    delete cache[name];
    writeAssCache(cache);
    renderAssCacheList();
    State.subsFiles = (State.subsFiles || []).filter((f) => !(f.cached && f.name === name));
    renderAssStatus();
    toast('Đã xóa khỏi cache.', 'success');
  }

  // Phát 1 file .ass trong cache: tạo song rồi bơm text trực tiếp (không cần fetch)
  async function playCachedAss(name) {
    const entry = readAssCache()[name];
    if (!entry || !entry.text) return;
    const file = { name: name, cached: true, text: entry.text, download_url: null };
    const song = buildAssSong(file);
    if (!song) {
      toast('ID sai — tên file phải bắt đầu bằng YouTube ID hợp lệ.', 'error', 4000);
      return;
    }
    await playSong(song);
    renderAssCacheList();
    renderAssStatus();
  }


  function renderAssStatus() {
    const statusEl = $('#assStatus');
    const countEl = $('#assRepoCount');
    const list = $('#assFileList');
    if (!statusEl) return;
    // Chỉ hiển thị file từ GitHub (loại bỏ file cache do user tạo)
    const repoFiles = (State.subsFiles || []).filter((f) => !f.cached);
    if (repoFiles.length === 0) {
      if (countEl) countEl.textContent = '';
      statusEl.textContent = 'Không có file .ass nào trong kho.';
      if (list) list.innerHTML = '';
      return;
    }
    // Cập nhật count trong tiêu đề
    if (countEl) countEl.textContent = '(' + repoFiles.length + ')';
    // Lọc theo từ khoá tìm kiếm
    const q = (State.assQuery || '').trim().toLowerCase();
    const filtered = q
      ? repoFiles.filter((f) => f.name.toLowerCase().includes(q))
      : repoFiles;
    // Hiển thị thông báo tìm kiếm (chỉ khi đang tìm)
    if (q) {
      statusEl.textContent = 'Tìm thấy ' + filtered.length + '/' + repoFiles.length + ' file .ass.';
      statusEl.classList.remove('hidden');
    } else {
      statusEl.textContent = '';
      statusEl.classList.add('hidden');
    }
    if (list) {
      if (filtered.length === 0) {
        list.innerHTML = '<div class="ass-file-item"><span class="dot"></span>Không có file khớp.</div>';
        return;
      }
      list.innerHTML = filtered.map((f) => {
        const yid = parseAssYoutubeId(f.name);
        const title = stripAssTitle(f.name);
        const isActive = State.currentSong && State.currentSong.id === 'ass:' + f.name;
        const cls = 'ass-file-item' + (yid ? ' clickable' : '') + (isActive ? ' active' : '');
        const badge = yid
          ? '<span class="ass-file-play-btn">▶</span>'
          : '<span class="ass-file-bad" title="File này không có YouTube ID hợp lệ">ID sai</span>';
        const thumb = yid
          ? '<span class="ass-file-thumb"><img src="https://i.ytimg.com/vi/' + yid + '/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest(\'.ass-file-thumb\').classList.add(\'no-img\')" /><span class="ass-thumb-dur">▶</span></span>'
          : '';
        return (
          '<div class="' + cls
          + '" data-ass="' + esc(f.name) + '" tabindex="0" role="button" aria-label="Mở video ' + esc(title) + '">'
          + thumb
          + '<span class="ass-file-name">' + esc(title) + '</span>'
          + badge
          + '</div>'
        );
      }).join('');
    }
  }

  // Lấy YouTube ID từ tên file .ass theo định dạng "youtubeID_tiêu đề.ass"
  function parseAssYoutubeId(name) {
    const base = String(name || '').replace(/\.ass$/i, '').trim();
    // YouTube ID thường là 11 ký tự [A-Za-z0-9_-], nằm đầu tên file, theo sau bởi "_" hoặc " "
    const m = base.match(/^([A-Za-z0-9_-]{11})(?=(\s|_)|$)/);
    return m ? m[1] : '';
  }

  // Bỏ tiền tố YouTube ID khỏi tên file để hiển thị tiêu đề video
  function stripAssTitle(name) {
    return String(name || '')
      .replace(/\.ass$/i, '')
      .replace(/^[A-Za-z0-9_-]{11}[\s_]+/, '')
      .trim() || String(name || '').replace(/\.ass$/i, '').trim();
  }

  // Dựng đối tượng bài hát từ 1 file .ass (dùng chung cho playAssSub & tiến/lùi bài)
  function buildAssSong(file) {
    const yid = parseAssYoutubeId(file.name);
    if (!yid) return null;
    return {
      id: 'ass:' + file.name,
      youtube_id: yid,
      ass_file: file.name,
      title: stripAssTitle(file.name),
      artist: '',
      anime: 'Phụ đề .ass',
      song_type: 'ASS'
    };
  }

  // Danh sách file .ass có YouTube ID hợp lệ (dùng làm playlist khi bấm tiến/lùi bài)
  function getAssPlaylist() {
    return (State.subsFiles || []).filter((f) => !!parseAssYoutubeId(f.name));
  }

  /* ──────────────────────────────────────────────────────
     5.1 PHỤ ĐỀ CACHE — file .ass lưu trên máy người dùng
     (localStorage, KHÔNG đồng bộ server). Dùng chung định dạng
     tên "youtubeID_tiêu đề.ass" để khớp video + playlist.
     ────────────────────────────────────────────────────── */
  const ASS_CACHE_KEY = 'kullanime_ass_cache_v1';

  function readAssCache() {
    try {
      const raw = localStorage.getItem(ASS_CACHE_KEY);
      if (!raw) return {};
      const c = JSON.parse(raw);
      return (c && typeof c === 'object') ? c : {};
    } catch (_e) { return {}; }
  }
  function writeAssCache(cache) {
    try { localStorage.setItem(ASS_CACHE_KEY, JSON.stringify(cache)); } catch (_e) {
      toast('Dung lượng Phụ đề Cache đã đầy — hãy xóa bớt file cũ.', 'warning', 4000);
    }
  }
  // Làm sạch tên: chỉ giữ ký tự an toàn, thay chuỗi trắng bằng '_'
  function sanitizeAssTitle(str) {
    return String(str || '')
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 120);
  }
  // Dựng tên file "youtubeID_tiêu đề.ass" từ link/ID YouTube + tiêu đề (tuỳ chọn)
  function buildAssCacheFileName(ytInput, titleInput) {
    const yid = parseYoutubeId(ytInput);
    const base = sanitizeAssTitle(titleInput);
    let name;
    if (yid) {
      name = base ? (yid + '_' + base) : yid;
    } else {
      name = base || 'untitled';
    }
    return name.replace(/\.ass$/i, '') + '.ass';
  }
  // Gộp file trong cache vào State.subsFiles (đánh dấu cached + giữ text)
  function mergeAssCacheIntoSubs() {
    const cache = readAssCache();
    const names = Object.keys(cache);
    if (!names.length) return;
    names.forEach((name) => {
      const entry = cache[name];
      if (!entry || !entry.text) return;
      // tránh trùng tên với file từ GitHub
      if (State.subsFiles.some((f) => f.name === name)) return;
      State.subsFiles.push({
        name: name,
        path: 'cache:' + name,
        download_url: null,
        size: (entry.text || '').length,
        cached: true,
        text: entry.text,
        addedAt: entry.addedAt || 0
      });
    });
  }

  // Kiểm tra bài hát hiện tại có phải là file .ass từ kho GitHub không
  function isAssSongId(id) {
    return typeof id === 'string' && id.indexOf('ass:') === 0;
  }

  // Mở video YouTube theo file .ass (click vào kết quả tìm kiếm)
  async function playAssSub(file) {
    if (!file) return;
    const song = buildAssSong(file);
    if (!song) {
      toast('ID sai — file "' + file.name + '" không có YouTube ID hợp lệ.', 'error', 4000);
      return;
    }
    await playSong(song);
    renderAssStatus();
  }

  // Khớp file .ass cho 1 bài hát: theo ass_file, hoặc theo youtube_id trong tên file
  function matchSubtitleFor(song) {
    if (!song || State.subsFiles.length === 0) return null;
    const yid = song.youtube_id;
    // 1) khớp theo ass_file đã chỉ định
    if (song.ass_file) {
      const exact = State.subsFiles.find((f) => f.name === song.ass_file);
      if (exact) return exact;
    }
    if (!yid) return null;
    // 2) khớp theo youtube_id đứng đầu tên file (pattern: {videoId} {title}.ass)
    const yidMatch = State.subsFiles.find((f) => {
      const base = f.name.replace(/\.ass$/i, '').trim();
      return base === yid || base.startsWith(yid + ' ') || base.startsWith(yid + '_');
    });
    return yidMatch || null;
  }

  /* ──────────────────────────────────────────────────────
     6. ASS ENGINE — PARSER + RENDERER
     Port nguyên lý render phụ đề ASS từ
     YouTube-Aegisub-Loader (parser.js + engine-css.js + globals.js):
     parseAssEngine() + assembleCue() + renderAssSubtitle() dưới đây thay
     thế parseAss() cũ — hỗ trợ Style, {\pos}, {\an}, karaoke {\k},
     màu/outline/shadow, xuống dòng {\N}.
     ────────────────────────────────────────────────────── */
  // (parseAss() cũ đã được thay bằng parseAssEngine() — xem bên dưới)
  // "h:mm:ss.cc" -> seconds (float)
  function parseAssTime(str) {
    const m = String(str).trim().match(/^(\d+):(\d{1,2}):(\d{1,2})[.:](\d{1,3})$/);
    if (!m) return null;
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const sec = parseInt(m[3], 10);
    const cs = parseInt(m[4].padEnd(3, '0').slice(0, 3), 10);
    return h * 3600 + min * 60 + sec + cs / 1000;
  }
  // seconds (float) -> "h:mm:ss.cc" (3 chữ số phần trăm giây, clamp không âm)
  function formatAssTimestamp(sec) {
    sec = Math.max(0, Number(sec) || 0);
    const h = Math.floor(sec / 3600);
    const min = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const cs = Math.round((sec - Math.floor(sec)) * 1000);
    return h + ':' + String(min).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + String(cs).padStart(3, '0');
  }
  // Shift toàn bộ timestamp trong text ASS bởi offsetMs (âm/không âm đều được).
  // Chỉ tác động các cặp timestamp "h:mm:ss.cc,h:mm:ss.cc" trong dòng Dialogue.
  function shiftAssTimestamps(text, offsetMs) {
    if (!text || !offsetMs) return text;
    const offsetSec = offsetMs / 1000;
    return String(text).replace(/(\d+:\d{1,2}:\d{1,2}[.:]\d{1,3}),(\d+:\d{1,2}:\d{1,2}[.:]\d{1,3})/g, (m, a, b) => {
      const ta = parseAssTime(a), tb = parseAssTime(b);
      if (ta == null || tb == null) return m;
      return formatAssTimestamp(ta + offsetSec) + ',' + formatAssTimestamp(tb + offsetSec);
    });
  }

  // &HAABBGGRR (ASS) -> #RRGGBB (CSS)
  function assToHex(assStr) {
    let clean = String(assStr || '').replace(/&H|&/gi, '');
    if (clean.length > 6) clean = clean.substring(2); // bỏ alpha
    while (clean.length < 6) clean = '0' + clean;
    return '#' + clean.substring(4, 6) + clean.substring(2, 4) + clean.substring(0, 2);
  }

  // #RRGGBB + alpha -> rgba()
  function hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  // Aegisub-style outline: vòng 8 hướng text-shadow + blur.
  function buildShadow(ow, bl, oc, useStroke) {
    const ow2 = Math.max(0, Number(ow) || 0);
    const bl2 = Math.max(0, Number(bl) || 0);
    if (ow2 <= 0 && bl2 <= 0) return 'none';
    if (useStroke) {
      // text-stroke lo viền sắc nét; shadow chỉ còn blur-glow (ow làm nở rộng)
      if (bl2 <= 0) return 'none';
      return '0 0 ' + Math.max(bl2 + ow2, 1) + 'px ' + oc;
    }
    const shadows = [];
    const ring = Math.max(1, Math.ceil(ow2));
    for (let x = -ring; x <= ring; x++) {
      for (let y = -ring; y <= ring; y++) {
        const d = Math.sqrt(x * x + y * y);
        if (d <= ow2 + 0.01) shadows.push(x + 'px ' + y + 'px 0 ' + oc);
      }
    }
    for (let i = 1; i <= Math.max(1, Math.ceil(bl2)); i++) {
      shadows.push('0 0 ' + (i * 2) + 'px ' + oc);
    }
    return shadows.length ? shadows.join(',') : 'none';
  }

  // Deep glow: nhiều lớp text-shadow chồng nhau (port từ globals.js)
  function buildDeepGlow(ow, bl, oc, useStroke) {
    const ow2 = Math.max(0, Number(ow) || 0);
    const bl2 = Math.max(0, Number(bl) || 0);
    if (ow2 <= 0 && bl2 <= 0) return 'none';
    const layers = [];
    if (useStroke) {
      for (let i = 1; i <= 4; i++) {
        const blur = (bl2 + ow2) * i * 1.2;
        layers.push('0 0 ' + Math.max(blur, 1) + 'px ' + oc);
      }
      return layers.join(', ');
    }
    for (let i = 1; i <= 4; i++) {
      const spread = ow2 * i * 1.2;
      const blur = bl2 * i * 1.2;
      layers.push(spread + 'px ' + spread + 'px ' + blur + 'px ' + oc + ', -' + spread + 'px -' + spread + 'px ' + blur + 'px ' + oc);
    }
    layers.push('0 0 ' + bl2 + 'px ' + oc);
    return layers.join(', ');
  }

  /* ──────────────────────────────────────────────────────
     HIỆU ỨNG ĐẶC BIỆT (SPECIAL EFFECT)
     Port từ extension engine-css.js. Các hàm render* nhận 1 spanWrap
     rồi lấp đầy nó bằng nội dung + style hiệu ứng. Dùng State.subsFrame
     (tăng mỗi tick updateCurrentSubtitle) thay cho _animFrameCount của
     extension; *0.016 để ước lượng thời gian giây (khớp cách extension dùng).
     ────────────────────────────────────────────────────── */

  // Lấy tốc độ riêng của từng hiệu ứng (mặc định theo từng effect)
  function effSpeed(key, fallback) {
    const sp = (State.subSettings && State.subSettings.effectSpeed) || {};
    const v = sp[key];
    return (v != null && !isNaN(Number(v))) ? Number(v) : fallback;
  }
  // Đồng hồ hiệu ứng (giây ước lượng, y như extension _animFrameCount*0.016)
  function effT() { return (State.subsFrame || 0) * 0.016; }
  // Shadow helper theo deepGlow setting hiện tại
  function effShadow(ow, bl, oc, useStroke) {
    const deepGlow = !!(State.subSettings && State.subSettings.deepGlow);
    return deepGlow ? buildDeepGlow(ow, bl, oc, useStroke) : buildShadow(ow, bl, oc, useStroke);
  }

  function renderRainbowOutline(spanWrap, lineText, ow, bl) {
    spanWrap.style.color = '#ffffff';
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = 'none';
    spanWrap.style.filter = '';
    spanWrap.style.position = 'relative';
    const textSpan = document.createElement('span');
    textSpan.textContent = lineText;
    textSpan.style.color = '#ffffff';
    textSpan.style.position = 'relative';
    textSpan.style.zIndex = '2';
    const shadowLayer = document.createElement('span');
    shadowLayer.textContent = lineText;
    shadowLayer.style.position = 'absolute';
    shadowLayer.style.left = '0';
    shadowLayer.style.top = '0';
    shadowLayer.style.color = 'transparent';
    shadowLayer.style.zIndex = '1';
    const speedMul = effSpeed('rainbow_outline', 1) * 0.8;
    const hueDeg = ((State.subsFrame || 0) * speedMul) % 360;
    if (ow > 0) {
      shadowLayer.style.textShadow = buildShadow(ow, bl, '#ff0000');
      shadowLayer.style.filter = 'hue-rotate(' + hueDeg + 'deg)';
    }
    shadowLayer.style.pointerEvents = 'none';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.appendChild(textSpan);
    spanWrap.appendChild(shadowLayer);
  }

  function renderRainbowOutlineRgb(spanWrap, lineText, ow, bl) {
    spanWrap.style.color = '#ffffff';
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = 'none';
    spanWrap.style.filter = '';
    spanWrap.style.position = 'relative';
    const speedMul = effSpeed('rainbow_outline_rgb', 1) * 1.2;
    const bgShift = 200 - (((State.subsFrame || 0) * speedMul) % 200);
    const textSpan = document.createElement('span');
    textSpan.textContent = lineText;
    textSpan.style.color = '#ffffff';
    textSpan.style.position = 'relative';
    textSpan.style.zIndex = '2';
    const shadowLayer = document.createElement('span');
    shadowLayer.textContent = lineText;
    shadowLayer.style.position = 'absolute';
    shadowLayer.style.left = '0';
    shadowLayer.style.top = '0';
    shadowLayer.style.zIndex = '1';
    shadowLayer.style.color = 'transparent';
    shadowLayer.style.webkitTextStroke = 'none';
    shadowLayer.style.pointerEvents = 'none';
    if (ow > 0) {
      shadowLayer.style.background = 'linear-gradient(90deg, #ff0000, #ff7f00, #ffff00, #00ff00, #0000ff, #4b0082, #9400d3, #ff0000)';
      shadowLayer.style.backgroundSize = '200% auto';
      shadowLayer.style.backgroundPosition = bgShift + '% 50%';
      shadowLayer.style.webkitBackgroundClip = 'text';
      shadowLayer.style.backgroundClip = 'text';
      shadowLayer.style.color = 'transparent';
      shadowLayer.style.textShadow = buildShadow(ow, bl, 'transparent');
      shadowLayer.style.webkitTextStroke = (ow * 2) + 'px transparent';
      shadowLayer.style.paintOrder = 'stroke fill';
    }
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.appendChild(textSpan);
    spanWrap.appendChild(shadowLayer);
  }

  function renderRainbowText(spanWrap, lineText, ow, bl, oc) {
    const speedMul = effSpeed('rainbow_text', 1) * 1.2;
    const bgShift = 200 - (((State.subsFrame || 0) * speedMul) % 200);
    const gradientColors = '#ff0000, #ff7f00, #ffff00, #00ff00, #0000ff, #4b0082, #9400d3, #ff0000';
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.textShadow = 'none';
    if (ow > 0) {
      const shadowLayer = document.createElement('span');
      shadowLayer.textContent = lineText;
      shadowLayer.style.cssText = 'position: absolute; left: 0; top: 0; color: transparent; z-index: 1; pointer-events: none; text-shadow: ' + buildShadow(ow, bl, oc) + ';';
      spanWrap.appendChild(shadowLayer);
    }
    const inner = document.createElement('span');
    inner.style.cssText =
      'background: linear-gradient(90deg, ' + gradientColors + ');' +
      'background-size: 200% auto;' +
      'background-position: ' + bgShift + '% 50%;' +
      '-webkit-background-clip: text; background-clip: text;' +
      'color: transparent; -webkit-text-fill-color: transparent;' +
      'text-shadow: none; -webkit-text-stroke: none;' +
      'position: relative; z-index: 2;';
    inner.textContent = lineText;
    spanWrap.appendChild(inner);
  }

  function renderShineSweep(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = 'transparent';
    const speed = effSpeed('shine_sweep', 4) * 0.08;
    const pos = (((State.subsFrame || 0) * speed * 100) % 200) - 50;
    const base = document.createElement('span');
    base.textContent = lineText;
    base.style.cssText = 'position:absolute;left:0;top:0;white-space:pre;color:' + c1 + ';text-shadow:' + effShadow(ow, bl, oc) + ';';
    spanWrap.appendChild(base);
    const shine = document.createElement('span');
    shine.textContent = lineText;
    shine.style.cssText = 'position:relative;color:transparent;white-space:pre;background:linear-gradient(90deg, rgba(255,255,255,0) 25%, rgba(255,255,255,0.95) 50%, rgba(255,255,255,0) 75%);background-size:200% auto;background-position:' + pos + '% 50%;-webkit-background-clip:text;background-clip:text;';
    spanWrap.appendChild(shine);
  }

  function renderSplitColor(spanWrap, lineText, ow, bl, oc) {
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = 'transparent';
    const outl = document.createElement('span');
    outl.textContent = lineText;
    outl.style.cssText = 'position:absolute;left:0;top:0;white-space:pre;color:transparent;text-shadow:' + effShadow(ow, bl, oc) + ';';
    spanWrap.appendChild(outl);
    const txt = document.createElement('span');
    txt.textContent = lineText;
    txt.style.cssText = 'position:relative;white-space:pre;color:transparent;background:linear-gradient(180deg, #ffffff 0%, #ffffff 50%, #4488ff 50%, #4488ff 100%);-webkit-background-clip:text;background-clip:text;';
    spanWrap.appendChild(txt);
  }

  function renderRetro80s(spanWrap, lineText, bl) {
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = '#ff44ff';
    spanWrap.style.textShadow = [
      '2px 2px 0 #00ffff', '4px 4px 0 #00ffff', '6px 6px 0 #00ffff',
      '8px 8px 0 #00ffff', '10px 10px 0 #00ffff',
      '0 0 ' + Math.max(bl, 2) + 'px #ff44ff',
      '0 0 ' + Math.max(bl + 4, 4) + 'px #ff44ff'
    ].join(',');
    spanWrap.style.fontWeight = 'bold';
    spanWrap.innerText = lineText;
  }

  function renderGolden(spanWrap, lineText, ow, bl) {
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = 'transparent';
    const outl = document.createElement('span');
    outl.textContent = lineText;
    outl.style.cssText = 'position:absolute;left:0;top:0;white-space:pre;color:transparent;text-shadow:' + effShadow(ow, bl, '#8b6914') + ';';
    spanWrap.appendChild(outl);
    const txt = document.createElement('span');
    txt.textContent = lineText;
    txt.style.cssText = 'position:relative;white-space:pre;color:transparent;background:linear-gradient(180deg, #d4a017 0%, #fff8dc 30%, #d4a017 50%, #b8860b 70%, #d4a017 100%);-webkit-background-clip:text;background-clip:text;';
    spanWrap.appendChild(txt);
  }

  function renderFloatHover(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = c1;
    spanWrap.style.textShadow = effShadow(ow, bl, oc);
    spanWrap.style.webkitTextStroke = 'none';
    const speed = effSpeed('float_hover', 5) * 0.1;
    const yOff = Math.sin(effT() * speed) * 8;
    spanWrap.style.transform = 'translateY(' + yOff + 'px)';
    spanWrap.innerText = lineText;
  }

  // Sine Wave: ký tự riêng rẽ nhấp nhô theo pha.
  function renderSineWave(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.innerHTML = '';
    spanWrap.style.color = c1;
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = effShadow(ow, bl, oc);
    const amp = (State.subSettings && State.subSettings.sineWaveAmplitude != null)
      ? Number(State.subSettings.sineWaveAmplitude) : 2;
    const speed = effSpeed('sine_wave', 8) * 0.3;
    const tSec = effT();
    String(lineText).split('').forEach((ch, chIdx) => {
      const cSpan = document.createElement('span');
      cSpan.style.display = 'inline-block';
      cSpan.style.whiteSpace = 'pre';
      const yOff = Math.sin(tSec * speed + chIdx * 0.5) * -amp;
      cSpan.style.transform = 'translateY(' + yOff + 'px)';
      cSpan.textContent = ch === ' ' ? '\u00A0' : ch;
      spanWrap.appendChild(cSpan);
    });
  }

  function renderGlowPulse(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = c1;
    spanWrap.style.webkitTextStroke = 'none';
    const speed = effSpeed('glow_pulse', 5) * 0.08;
    const breathe = 0.5 + Math.sin(effT() * speed) * 0.5;
    const pulseBlur = Math.max(0, bl * breathe);
    const pulseOw = Math.max(0, ow * (0.5 + breathe * 0.5));
    spanWrap.style.textShadow = effShadow(pulseOw, pulseBlur, oc);
    spanWrap.innerText = lineText;
  }

  // ============ Bổ sung đủ toàn bộ hiệu ứng từ extension engine-css.js ============

  // Breathe / Zoom Pulse
  function renderBreathe(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = c1;
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = effShadow(ow, bl, oc);
    const speed = effSpeed('breathe', 3) * 0.06;
    const scale = 1 + Math.sin(effT() * speed) * 0.05;
    spanWrap.style.transform = 'scale(' + scale + ')';
    spanWrap.innerText = lineText;
  }

  // Jello (nhún nhảy khi xuất hiện rồi ổn định)
  function renderJello(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = c1;
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = effShadow(ow, bl, oc);
    const speed = effSpeed('jello', 6) * 0.2;
    const age = (State.subsFrame || 0) % 60;
    let scaleX = 1, scaleY = 1;
    if (age < 12) {
      const t = age / 12;
      scaleX = 1 - Math.sin(t * Math.PI * 2) * 0.15 * (1 - t);
      scaleY = 1 + Math.sin(t * Math.PI * 2) * 0.1 * (1 - t);
    } else {
      const t = effT() * speed;
      scaleX = 1 + Math.sin(t * 2) * 0.01;
      scaleY = 1 - Math.sin(t * 2) * 0.005;
    }
    spanWrap.style.transform = 'scale(' + scaleX + ', ' + scaleY + ')';
    spanWrap.innerText = lineText;
  }

  // Typewriter: 1 lần duy nhất theo thời gian dòng đã hiển thị (không lặp)
  function renderTypewriter(spanWrap, lineText, ow, bl, oc, c1, elapsedMs) {
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = c1;
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = effShadow(ow, bl, oc);
    spanWrap.style.overflow = 'hidden';
    spanWrap.style.whiteSpace = 'nowrap';
    const speed = effSpeed('typewriter', 10) * 0.03;
    const timeElapsedMs = Math.max(0, Number(elapsedMs) || 0);
    const charCount = Math.min(Math.floor(timeElapsedMs / (200 / speed)), lineText.length);
    spanWrap.innerText = lineText.slice(0, charCount) || '';
  }

  // Pulse / Heartbeat (nhịp đập đôi)
  function renderPulse(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = c1;
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = effShadow(ow, bl, oc);
    const speed = effSpeed('pulse', 6) * 0.15;
    const t = effT() * speed;
    const phase = t % (Math.PI * 2);
    let scale = 1;
    if (phase < 0.15) scale = 1 + 0.08;
    else if (phase < 0.3) scale = 1 - 0.02;
    else if (phase < 0.45) scale = 1 + 0.05;
    spanWrap.style.transform = 'scale(' + scale + ')';
    spanWrap.innerText = lineText;
  }

  // Shake / Quake (rung ngẫu nhiên)
  function renderShake(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = c1;
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = effShadow(ow, bl, oc);
    const intensity = effSpeed('shake', 8) * 0.15;
    const dx = (Math.random() - 0.5) * intensity * 2;
    const dy = (Math.random() - 0.5) * intensity * 2;
    spanWrap.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
    spanWrap.innerText = lineText;
  }

  // Glitch (lỗi hình ảnh đỏ/xanh lục chớp chớp)
  function renderGlitch(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    const speed = effSpeed('glitch', 5) * 0.05;
    const glitchFrame = Math.sin(effT() * speed);
    const isGlitch = Math.abs(glitchFrame) > 0.85;
    const mainSpan = document.createElement('span');
    mainSpan.textContent = lineText;
    mainSpan.style.cssText = 'color:' + c1 + ';text-shadow:' + effShadow(ow, bl, oc) + ';position:relative;z-index:2;';
    spanWrap.appendChild(mainSpan);
    if (isGlitch) {
      const glitchRange = glitchFrame * 6;
      const red = document.createElement('span');
      red.textContent = lineText;
      red.style.cssText = 'position:absolute;left:' + glitchRange + 'px;top:0;color:#ff0000;opacity:0.7;z-index:1;text-shadow:none;';
      spanWrap.appendChild(red);
      const green = document.createElement('span');
      green.textContent = lineText;
      green.style.cssText = 'position:absolute;left:' + (-glitchRange) + 'px;top:0;color:#00ff00;opacity:0.7;z-index:1;text-shadow:none;';
      spanWrap.appendChild(green);
    }
  }

  // Ghosting / Drunk (đi kèm bóng ma lệch)
  function renderGhosting(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    const mainSpan = document.createElement('span');
    mainSpan.textContent = lineText;
    mainSpan.style.cssText = 'color:' + c1 + ';text-shadow:' + effShadow(ow, bl, oc) + ';position:relative;z-index:3;';
    spanWrap.appendChild(mainSpan);
    const speed = effSpeed('ghosting', 3) * 0.08;
    const t = effT() * speed;
    const offX = Math.sin(t) * 15;
    const offY = Math.cos(t * 0.7) * 8;
    const g1 = document.createElement('span');
    g1.textContent = lineText;
    g1.style.cssText = 'position:absolute;left:' + offX + 'px;top:' + offY + 'px;color:' + c1 + ';opacity:0.2;z-index:1;text-shadow:none;filter:blur(3px);';
    spanWrap.appendChild(g1);
    const g2 = document.createElement('span');
    g2.textContent = lineText;
    g2.style.cssText = 'position:absolute;left:' + (-offX * 0.6) + 'px;top:' + (-offY * 0.6) + 'px;color:' + c1 + ';opacity:0.15;z-index:2;text-shadow:none;filter:blur(5px);';
    spanWrap.appendChild(g2);
  }

  // Water Reflection (chữ + bóng phản chiếu lộn ngược mờ)
  function renderWaterReflection(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    const mainSpan = document.createElement('span');
    mainSpan.textContent = lineText;
    mainSpan.style.cssText = 'color:' + c1 + ';text-shadow:' + effShadow(ow, bl, oc) + ';display:block;';
    spanWrap.appendChild(mainSpan);
    const ref = document.createElement('span');
    ref.textContent = lineText;
    ref.style.cssText = 'display:block;color:' + c1 + ';text-shadow:' + effShadow(ow, bl, oc) + ';transform:scaleY(-1);opacity:0.35;filter:blur(2px);margin-top:4px;';
    spanWrap.appendChild(ref);
  }

  // 3D Block (viền khối cứng 4 lớp)
  function render3DBlock(spanWrap, lineText, ow, bl, oc, c1) {
    spanWrap.innerHTML = '';
    spanWrap.style.display = 'inline-block';
    spanWrap.style.position = 'relative';
    spanWrap.style.color = c1;
    spanWrap.style.webkitTextStroke = 'none';
    spanWrap.style.textShadow = [
      '1px 1px 0 ' + oc,
      '2px 2px 0 ' + oc,
      '3px 3px 0 ' + oc,
      '4px 4px 0 ' + oc
    ].join(',');
    spanWrap.innerText = lineText;
  }

  // Dispatcher hiệu ứng cho 1 dòng không-karaoke. Nhận spanWrap rỗng rồi đổ nội dung.
  function renderAssEffect(spanWrap, eff, lineText, ow, bl, oc, c1, elapsedMs) {
    if (!eff || eff === 'none') { spanWrap.innerText = lineText; return; }
    if (eff === 'rainbow_outline') renderRainbowOutline(spanWrap, lineText, ow, bl);
    else if (eff === 'rainbow_outline_rgb') renderRainbowOutlineRgb(spanWrap, lineText, ow, bl);
    else if (eff === 'rainbow_text') renderRainbowText(spanWrap, lineText, ow, bl, oc);
    else if (eff === 'sine_wave') renderSineWave(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'shine_sweep') renderShineSweep(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'split_color') renderSplitColor(spanWrap, lineText, ow, bl, oc);
    else if (eff === 'retro_80s') renderRetro80s(spanWrap, lineText, bl);
    else if (eff === 'golden') renderGolden(spanWrap, lineText, ow, bl);
    else if (eff === 'float_hover') renderFloatHover(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'glow_pulse') renderGlowPulse(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'breathe') renderBreathe(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'jello') renderJello(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'typewriter') renderTypewriter(spanWrap, lineText, ow, bl, oc, c1, elapsedMs);
    else if (eff === 'pulse') renderPulse(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'shake') renderShake(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'glitch') renderGlitch(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'ghosting') renderGhosting(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'water_reflection') renderWaterReflection(spanWrap, lineText, ow, bl, oc, c1);
    else if (eff === 'd3d_block') render3DBlock(spanWrap, lineText, ow, bl, oc, c1);
    else { spanWrap.style.color = c1; spanWrap.style.textShadow = effShadow(ow, bl, oc); spanWrap.innerText = lineText; }
  }

  // Hệ số co font: canvas đo ascent/descent -> customResize (~0.7-0.9)
  const _fontResizeCache = {};

  function getFontResize(fontFamily) {
    const key = String(fontFamily || '');
    if (_fontResizeCache[key] !== undefined) return _fontResizeCache[key];
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 100;
      const ctx = canvas.getContext('2d');
      const usedFontSize = 2048;
      ctx.font = usedFontSize + 'px "' + key + '"';
      const metrics = ctx.measureText('MgÀ');
      const ascent = metrics.actualBoundingBoxAscent || usedFontSize * 0.7;
      const descent = metrics.actualBoundingBoxDescent || usedFontSize * 0.3;
      const total = ascent + descent;
      const resize = total > 0 ? usedFontSize / total : 1;
      _fontResizeCache[key] = resize;
      return resize;
    } catch (_e) { return 1; }
  }

  // Aegisub 1-9 -> {h,v}
  function alignToHV(a) {
    a = Number(a) || 2;
    const h = (a % 3 === 1) ? 'left' : (a % 3 === 0) ? 'right' : 'center';
    let v;
    if (a >= 7) v = 'top';
    else if (a >= 4) v = 'mid';
    else v = 'bottom';
    return { h, v };
  }

  // ── Toạ độ anchor (điểm neo) trong hệ PlayRes — mô phỏng chính xác Aegisub ──
  // X: lề trái/ phải là khoảng cách thực từ mép; khi căn giữa thì lấy tâm giữa
  //     vùng còn lại sau khi trừ cả MarginL lẫn MarginR (giống libass).
  // Y (điểm neo): top → cách mép trên đúng MarginV; bottom → cách mép dưới đúng
  //     MarginV; mid → giữa khung. Trình render sẽ dùng translate để áp neo này.
  function assAnchorX(align, mL, mR, playResX) {
    const hv = alignToHV(align);
    if (hv.h === 'left') return mL;
    if (hv.h === 'right') return playResX - mR;
    return mL + (playResX - mL - mR) / 2;
  }
  function assAnchorY(align, mV, playResY) {
    const hv = alignToHV(align);
    if (hv.v === 'top') return mV;
    if (hv.v === 'bottom') return playResY - mV;
    return playResY / 2;
  }

  // Tách chuỗi ASS thành mảng đoạn karaoke: [{text,time}], time=ms từ đầu dòng.
  function splitAssKaraoke(rawText) {
    const segments = [];
    let leadingTime = 0;
    let current = '';
    let pendingTime = null;
    const flush = () => {
      if (current) { segments.push({ text: current, time: pendingTime }); current = ''; pendingTime = null; }
    };
    for (let i = 0; i < rawText.length; i++) {
      const ch = rawText[i];
      if (ch === '{') {
        flush();
        const end = rawText.indexOf('}', i);
        const tag = end === -1 ? rawText.slice(i) : rawText.slice(i, end + 1);
        const km = tag.match(/\\([kK](?:[fpo])?)([\d.]+)/);
        if (km) {
          pendingTime = leadingTime;
          leadingTime += (parseFloat(km[2]) || 0) * 10; // centiseconds -> ms
        }
        i = end === -1 ? rawText.length - 1 : end;
        continue;
      }
      current += ch;
    }
    flush();
    return { segments, totalMs: leadingTime };
  }

  // Parse toàn bộ .ass -> { subtitles, styleSettings, playResX, playResY }
  function parseAssEngine(content) {
    const subtitles = [];
    const styleSettings = {};
    let playResX = 384, playResY = 288;
    const mx = String(content).match(/PlayResX:\s*(\d+)/i);
    const my = String(content).match(/PlayResY:\s*(\d+)/i);
    if (mx) playResX = parseInt(mx[1], 10);
    if (my) playResY = parseInt(my[1], 10);

    const lines = String(content || '').split(/\r?\n/);
    let section = '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith(';') || line.startsWith('!')) continue;
      if (line.startsWith('[')) { section = line.toLowerCase(); continue; }
      if (section.includes('styles') && line.startsWith('Style:')) {
        const p = line.substring(6).split(',');
        if (p.length < 10) continue;
        const name = (p[0] || '').trim();
        if (!name) continue;
        const marginL = p[19] ? (parseInt(p[19].trim(), 10) || 10) : 10;
        const marginR = p[20] ? (parseInt(p[20].trim(), 10) || 10) : 10;
        const marginV = p[21] ? (parseInt(p[21].trim(), 10) || 10) : 10;
        const align = p[18] ? (parseInt(p[18].trim(), 10) || 2) : 2;
        const hv = alignToHV(align);
        // Toạ độ gốc giống Aegisub: lề Margin chính là khoảng cách thực từ mép khung
        // (không cộng thêm offset ảo +20). X định tâm theo cả 2 lề L/R.
        const anX = assAnchorX(align, marginL, marginR, playResX);
        const anY = assAnchorY(align, marginV, playResY);
        styleSettings[name] = {
          color1: assToHex(p[3]), color2: assToHex(p[4]), color3: assToHex(p[5]),
          origColor1: assToHex(p[3]), origColor2: assToHex(p[4]), origColor3: assToHex(p[5]),
          fontSize: p[2] ? (parseFloat(p[2].trim()) || 20) : 20,
          origFontSize: p[2] ? (parseFloat(p[2].trim()) || 20) : 20,
          outlineWidth: p[16] ? (parseFloat(p[16].trim()) || 2) : 2,
          origOutlineWidth: p[16] ? (parseFloat(p[16].trim()) || 2) : 2,
          shadow: p[17] ? (parseFloat(p[17].trim()) || 0) : 0,
          spacing: p[13] ? (parseFloat(p[13].trim()) || 0) : 0,
          origSpacing: p[13] ? (parseFloat(p[13].trim()) || 0) : 0,
          fontName: (p[1] || '').trim(),
          align: align, marginL: marginL, marginR: marginR, marginV: marginV,
          origAlign: align, origMarginL: marginL, origMarginR: marginR, origMarginV: marginV,
          posX: anX, posY: anY, blur: 2, posOverridden: false,
          override: !(State.subSettings && State.subSettings.useGlobalStyles),
          visible: true
        };
        continue;
      }
      if (section.includes('events') && line.startsWith('Dialogue:')) {
        const p = line.substring(9).split(',');
        if (p.length < 10) continue;
        const start = parseAssTime((p[1] || '').trim());
        const end = parseAssTime((p[2] || '').trim());
        if (start == null || end == null) continue;
        const style = (p[3] || '').trim();
        const rawText = p.slice(9).join(',').trim().replace(/\\h/g, ' ');
        if (!rawText) continue;
        subtitles.push(assembleCue(rawText, style, styleSettings, playResX, playResY, start, end));
      }
    }
    subtitles.sort((a, b) => a.start - b.start);
    return { subtitles, styleSettings, playResX, playResY };
  }
  // Ghép 1 dialogue thành đối tượng cue cấu trúc cho renderer.
  function assembleCue(rawText, style, styleSettings, playResX, playResY, start, end) {
    const st = styleSettings[style] || {
      color1: '#ffffff', color3: '#000000',
      fontSize: 20, outlineWidth: 2, shadow: 0, spacing: 0,
      fontName: '', align: 2, marginL: 10, marginR: 10, marginV: 10,
      posX: playResX / 2, posY: playResY - 30, blur: 2
    };
    // ---- Parse các override chính ----
    let pos = null, an = null, a = null, ovFs = null, ovC1 = null, ovC3 = null;
    let ovBord = null, ovBlur = null, ovSpacing = null, ovBold = null, ovItalic = null;
    let ovScaleX = 100, ovScaleY = 100;
    const tagRe = /\{([^}]*)\}/g;
    let m;
    while ((m = tagRe.exec(rawText)) !== null) {
      const inner = m[1];
      const pm = inner.match(/\\pos\s*\(([^,)]+),([^)]+)\)/i);
      if (pm) { pos = { x: parseFloat(pm[1]), y: parseFloat(pm[2]) }; continue; }
      const anm = inner.match(/\\an(\d)/i);
      if (anm) { an = parseInt(anm[1], 10); continue; }
      const am = inner.match(/\\a(\d)/i);
      if (am) { a = parseInt(am[1], 10); continue; }
      const fsm = inner.match(/\\fs(-?[\d.]+)/i);
      if (fsm) { ovFs = parseFloat(fsm[1]); continue; }
      const c1m = inner.match(/\\1c&?H?([0-9A-Fa-f]{6})/i);
      if (c1m) { ovC1 = assToHex(c1m[1]); continue; }
      const c3m = inner.match(/\\3c&?H?([0-9A-Fa-f]{6})/i);
      if (c3m) { ovC3 = assToHex(c3m[1]); continue; }
      const bm = inner.match(/\\bord([\d.]+)/i);
      if (bm) { ovBord = parseFloat(bm[1]); continue; }
      const blm = inner.match(/\\blur([\d.]+)/i);
      if (blm) { ovBlur = parseFloat(blm[1]); continue; }
      const spm = inner.match(/\\fsp([\d.]+)/i);
      if (spm) { ovSpacing = parseFloat(spm[1]); continue; }
      const bxm = inner.match(/\\fscx([\d.]+)/i);
      if (bxm) { ovScaleX = parseFloat(bxm[1]); continue; }
      const bym = inner.match(/\\fscy([\d.]+)/i);
      if (bym) { ovScaleY = parseFloat(bym[1]); continue; }
      const b1m = inner.match(/\\bi?\s*(\d)/i);
      if (b1m && /\\b/.test(inner)) { ovBold = b1m[1] === '1'; continue; }
      const i1m = inner.match(/\\i\s*(\d)/i);
      if (i1m) { ovItalic = i1m[1] === '1'; continue; }
    }
    // ---- Alignment & vị trí hiệu lực ----
    let effAlign = st.align;
    if (an) effAlign = an;
    else if (a) effAlign = a;
    const hv = alignToHV(effAlign);
    // Lề hiệu lực: ưu tiên lề style (hoặc override từng dòng — đơn giản hoá ở đây).
    const effMarginL = (st.marginL != null) ? st.marginL : 10;
    const effMarginR = (st.marginR != null) ? st.marginR : 10;
    const effMarginV = (st.marginV != null) ? st.marginV : 10;
    // Vị trí mặc định theo Aegisub (điểm neo theo Alignment + lề).
    let posX = assAnchorX(effAlign, effMarginL, effMarginR, playResX);
    let posY = assAnchorY(effAlign, effMarginV, playResY);
    const hasPos = !!pos;
    if (pos) { posX = pos.x; posY = pos.y; }
    // ---- Dòng + văn bản sạch ----
    const rawLines = rawText.split(/\\N/gi);
    const hasKara = /\\[kK][fpo]?[\d.]+/i.test(rawText);
    const idx = rawText.indexOf('\u0000');
    let cleanText = String(rawText).replace(/\{[^}]*\}/g, ' ').replace(/\\[Nn]/g, ' ');
    if (idx !== -1) cleanText = cleanText.substring(0, idx);
    return {
      start, end, style,
      cleanText: cleanText.replace(/\s+/g, ' ').trim(),
      rawLines: rawLines,
      align: effAlign, posX, posY, hasKara: hasKara,
      marginL: effMarginL, marginR: effMarginR, marginV: effMarginV,
      hasPos: hasPos, anchorV: hv.v,
      ovFs, ovC1, ovC3, ovBord, ovBlur, ovSpacing, ovBold, ovItalic,
      ovScaleX, ovScaleY
    };
  }
  /* ---- RENDER ASS CUE (engine) ----
     Chuyển 1 cue (đã parse bởi assembleCue) thành phần tử DOM với đúng
     style/vị trí/màu/viền/glow + karaoke {\\k} + xuống dòng {\\N}.          */
  // Parse karaoke của 1 cue: trả về [{line, syllables:[{text,start,dur}]}], ms tính từ đầu cue.
  function parseKaraokeCue(rawLines) {
    const groups = [];
    let cumulative = 0;
    (rawLines || []).forEach((rawPart) => {
      const re = /\{(?:\\[kK][fpo]?)(\d+)\}([^{]*)/g;
      const syls = [];
      let lineDur = 0;
      let m;
      while ((m = re.exec(String(rawPart))) !== null) {
        const d = (parseInt(m[1], 10) || 0) * 10; // centiseconds -> ms
        syls.push({ text: m[2], start: cumulative + lineDur, dur: d });
        lineDur += d;
      }
      cumulative += lineDur;
      groups.push({ line: String(rawPart).replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim(), syllables: syls });
    });
    return groups;
  }

  // Xây 1 div chứa toàn bộ cue với style/vị trí + karaoke.
  function renderAssCue(cue) {
    const gs = State.subSettings || {};
    const st = (State.styleSettings && State.styleSettings[cue.style]) || {};
    // Bỏ qua style đã ẩn bởi nút 👁️ trong tab "Cài đặt từng style"
    if (st.visible === false) return document.createDocumentFragment();
    const pX = State.playResX || 384;
    const pY = State.playResY || 288;
    const align = cue.align || 2;
    const hv = alignToHV(align);
    // Chế độ hiển thị: dùng trực tiếp useGlobalStyles để tránh bất đồng bộ với st.override.
    // - useGlobalStyles=true  (tab "🌍 Cài đặt chung"): format dùng gs.* (chung), vị trí vẫn lấy per-style.
    // - useGlobalStyles=false (tab "🎨 Cài đặt từng style"): mỗi style dùng st.* riêng của nó.
    const useGlobal = !!(State.subSettings && State.subSettings.useGlobalStyles);
    const isO = useGlobal ? false : (st.override !== false);

    // ---- Scale theo chiều cao vùng video (y như extension engine-css.js) ----
    // scaleH = chiều cao khung video / PlayResY. KHÔNG đặt floor cao vì sẽ phá vỡ
    // tỷ lệ: muốn chữ co/giãn đúng tỷ lệ với khung video (cả fullscreen lẫn không).
    let scaleH = (State.subOverlayHeight > 0 && pY > 0)
      ? (State.subOverlayHeight / pY) : 1;
    // Chỉ giữ floor rất thấp chống trường hợp overlay chưa đo được (~0) lúc vừa phát
    if (scaleH < 0.1) scaleH = 0.1;
    const customResize = getFontResize(isO ? (st.fontName || gs.fontFamily || '') : (gs.fontFamily || '')) || 1;
    const textZoom = (gs.textZoom > 0 && gs.textZoom <= 3) ? gs.textZoom : 0.9;

    // ---- Font size hiệu dụng (base * scaleH * customResize * textZoom) ----
    // Use Global (isO=false): dùng gs.fontSize (thanh trượt Cỡ chữ trong tab common).
    // Use Style  (isO=true) : dùng st.fontSize (cỡ chữ riêng từng style trong file .ass),
    //   chỉnh bằng ô S trong danh sách style — độc lập với gs.fontSize.
    const masterFs = (gs.fontSize && gs.fontSize > 0) ? gs.fontSize : 70;
    let baseFs = isO ? (st.fontSize || st.origFontSize || masterFs) : masterFs;
    if (cue.ovFs != null) baseFs = cue.ovFs;
    baseFs = baseFs * ((cue.ovScaleY || 100) / 100);
    // Cỡ chữ tỷ lệ với khung video. Nếu file .ass là 4K (PlayResY=2160) thì scaleH
    // rất nhỏ trên khung nhỏ → chữ bé xíu. floor TỶ LỆ (xem bên dưới) khắc phục.
    const fsRaw = baseFs * scaleH * customResize * textZoom * ((gs.fontScale != null ? gs.fontScale : 100) / 100);
    // Dùng floor TỶ LỆ theo chiều cao khung video (~2.5%) thay vì floor px cố định:
    // giữ proportional giữa fullscreen/non-fullscreen (chữ co/giãn đều) mà vẫn đảm bảo
    // đọc được. Nếu fsRaw tự nhiên đã to hơn ngưỡng thì giữ nguyên (không phình).
    const minFs = Math.max(6, (State.subOverlayHeight || 0) * 0.025);
    const fs = Math.max(minFs, fsRaw);

    // DEBUG (tạm): in giá trị thực tế để kiểm tra tỷ lệ chữ so với khung video
    if (typeof console !== 'undefined') {
      if (Date.now() - (State._dbgT || 0) > 1000) {
        State._dbgT = Date.now();
        console.log('[ass] scaleH=%s masterFs=%s baseFs=%s textZoom=%s customResize=%s → fs=%s (raw=%s,min=%s) subH=%s pY=%s',
          scaleH.toFixed(3), masterFs, baseFs.toFixed(1), textZoom, customResize, fs.toFixed(1), fsRaw.toFixed(1), minFs.toFixed(1), State.subOverlayHeight, pY);
      }
    }

    // ---- Màu / viền / glow (style override hoặc global setting) ----
    let c1 = isO ? (st.color1 || '#ffffff') : (gs.color1 || '#ffffff');
    let c3 = isO ? (st.color3 || '#000000') : (gs.color3 || '#000000');
    if (cue.ovC1) c1 = cue.ovC1;
    if (cue.ovC3) c3 = cue.ovC3;
    let ow = isO
      ? (st.outlineWidth != null ? st.outlineWidth : (gs.outlineWidth || 0))
      : (gs.outlineWidth || 0);
    if (cue.ovBord != null) ow = cue.ovBord;
    ow = Math.max(0, ow * ((cue.ovScaleX || 100) / 100)) * scaleH;
    let bl = isO
      ? (st.blur != null ? st.blur : (gs.blur || 0))
      : (gs.blur || 0);
    if (cue.ovBlur != null) bl = cue.ovBlur;
    bl = Math.max(0, bl) * scaleH;
    const spacing = cue.ovSpacing != null ? cue.ovSpacing : (st.spacing || gs.letterSpacing || 0);
    const bold = cue.ovBold != null ? cue.ovBold : (gs.isBold !== false);
    const italic = cue.ovItalic != null ? cue.ovItalic : !!gs.isItalic;
    const useStroke = !!gs.useTextStroke;
    const deepGlow = !!gs.deepGlow;
    const useBox = !!gs.useBox;
    const boxColor = gs.boxColor || '#000000';
    const boxOpacity = (gs.boxOpacity != null ? gs.boxOpacity : 0.5);
    const boxBlur = (gs.boxBlur != null ? Number(gs.boxBlur) : 0);
    const letterSpacing = gs.letterSpacing || 0;

    // ---- Font family (style font hoặc global) ----
    let fontName = (st.fontName || '').replace(/["']/g, '');
    if (!isO || !fontName) fontName = (gs.fontFamily || '').replace(/["']/g, '');
    const shadow = deepGlow
      ? buildDeepGlow(ow, bl, c3, useStroke)
      : buildShadow(ow, bl, c3, useStroke);
    const strokeCss = (useStroke && ow > 0)
      ? ('-webkit-text-stroke:' + Math.max(ow, 1) + 'px ' + c3 + '; paint-order:stroke fill;')
      : '';

    const div = document.createElement('div');
    div.className = 'ass-cue';
    const useFont = fontName ? '\'' + fontName + '\', sans-serif' : 'inherit';

    // ---- Vị trí theo tỷ lệ PlayRes (giống Aegisub: Alignment + Margin) ----
    // Ưu tiên: (1) dòng có \pos → dùng toạ độ cố định; (2) style được người dùng
    // kéo X/Y trong tab "từng style" (posOverridden) → dùng toạ độ thủ công;
    // (3) mặc định → tính lại điểm neo từ Alignment + MarginL/R/V mỗi lần render
    //     để khớp chính xác với Aegisub (không bị "đóng băng" từ lúc parse).
    let anchorX, anchorY, anchorV = cue.anchorV || hv.v;
    let anchorH = hv.h;
    if (cue.hasPos) {
      anchorX = cue.posX; anchorY = cue.posY;
    } else if (st && st.posOverridden && st.posX != null && st.posY != null) {
      anchorX = st.posX; anchorY = st.posY;
    } else {
      const mL = (cue.marginL != null) ? cue.marginL : 10;
      const mR = (cue.marginR != null) ? cue.marginR : 10;
      const mV = (cue.marginV != null) ? cue.marginV : 10;
      anchorX = assAnchorX(cue.align || 2, mL, mR, pX);
      anchorY = assAnchorY(cue.align || 2, mV, pY);
    }
    const leftPct = (anchorX / pX * 100);
    const topPct = (anchorY / pY * 100);
    let tx = '-50%', ty = '-50%';
    if (anchorH === 'left') tx = '0%';
    else if (anchorH === 'right') tx = '-100%';
    if (anchorV === 'top') ty = '0%';
    else if (anchorV === 'mid') ty = '-50%';
    else ty = '-100%';
    const textAlign = anchorH === 'left' ? 'left' : anchorH === 'right' ? 'right' : 'center';

    // ---- Auto-wrap: tính width theo khung hình ----
    // Cue có \\pos / pos override (điểm neo tuyệt đối) → bỏ qua marginL/R;
    // cue bình thường → text area = pX - marginL - marginR (giống Aegisub).
    const autoWrap = !!(gs && gs.autoWrap);
    let wrapMaxW = 0;
    if (autoWrap) {
      const oW = State.subOverlayWidth || 0;
      if (oW > 0) {
        const scaleW = oW / pX;
        let mL = 0, mR = 0;
        if (!cue.hasPos && !(st && st.posOverridden && st.posX != null && st.posY != null)) {
          mL = (cue.marginL != null) ? cue.marginL : 10;
          mR = (cue.marginR != null) ? cue.marginR : 10;
        }
        wrapMaxW = Math.max(100, (pX - mL - mR) * scaleW);
      }
    }

    // Lưu dữ liệu cho bước tách chồng lấn (collision resolution): vector dịch dọc.
    div.dataset.v = anchorV;         // 'top' | 'bottom' | 'mid'
    div.dataset.tx = tx;             // translate ngang
    div.dataset.ty = ty;             // translate dọc gốc
    div.dataset.off = '0';           // pixel dịch thêm do chồng lấn

    div.style.cssText =
      'position:absolute; left:' + leftPct + '%; top:' + topPct + '%;' +
      'transform:translate(' + tx + ',' + ty + ');' +
      'font-size:' + fs + 'px;' +
      'font-family:' + useFont + ';' +
      'font-weight:' + (bold ? '700' : '400') + ';' +
      'font-style:' + (italic ? 'italic' : 'normal') + ';' +
      'text-decoration:' + (gs.isUnderline ? 'underline' : 'none') + ';' +
      (gs.isStrike ? 'text-decoration-line:line-through;' : '') +
      'letter-spacing:' + (letterSpacing || spacing) + 'px;' +
      'text-align:' + textAlign + ';' +
      'color:' + c1 + ';' +
      'text-shadow:' + shadow + ';' +
      strokeCss +
      ((wrapMaxW > 0) ? 'white-space:normal; width:max-content; max-width:' + wrapMaxW.toFixed(0) + 'px;' : 'white-space:nowrap;') +
      ' pointer-events:none; z-index:20;';

    const applyBox = (el) => {
      if (useBox) {
        el.style.backgroundColor = hexToRgba(boxColor, boxOpacity);
        el.style.padding = '4px 10px';
        el.style.borderRadius = '6px';
        el.style.display = 'inline-block';
        if (boxBlur > 0) {
          el.style.backdropFilter = 'blur(' + boxBlur + 'px)';
          el.style.webkitBackdropFilter = 'blur(' + boxBlur + 'px)';
        }
      }
    };

    // ---- Hiển thị từng dòng (hỗ trợ \\N + karaoke) ----
    const groups = cue.hasKara ? parseKaraokeCue(cue.rawLines) : null;
    const nowMs = (State.lastRenderTime - cue.start) * 1000;
    // ---- Fade In / Out: áp dụng opacity theo fadIn (ms) / fadOut (ms) ----
    const fadInMs = gs.fadIn || 0;
    const fadOutMs = gs.fadOut || 0;
    const cueDurMs = (cue.end - cue.start) * 1000;
    if (fadInMs > 0 || fadOutMs > 0) {
      let opacity = 1;
      if (fadInMs > 0 && nowMs >= 0 && nowMs < fadInMs) {
        opacity = Math.min(opacity, nowMs / fadInMs);
      }
      if (fadOutMs > 0 && nowMs > cueDurMs - fadOutMs && nowMs <= cueDurMs) {
        opacity = Math.min(opacity, Math.max(0, (cueDurMs - nowMs) / fadOutMs));
      }
      if (opacity < 1) div.style.opacity = Math.max(0, Math.min(1, opacity));
    }
    // Khoảng cách giữa các dòng: hệ số nhân theo cỡ chữ (100 = cách đúng 1 hàng chữ).
    const lsMult = (gs.lineSpacing != null && gs.lineSpacing > 0) ? gs.lineSpacing : 135;
    const lineSpacing = fs * (lsMult / 100);
    const totalLines = groups ? groups.length : (cue.rawLines || []).length;
    const baseY = hv.v === 'top' ? 0 : hv.v === 'mid'
      ? -((totalLines - 1) * lineSpacing) / 2
      : -((totalLines - 1) * lineSpacing);

    const makeLineDiv = (top) => {
      const d = document.createElement('div');
      let css = 'position:relative; top:' + top + 'px;';
      if (wrapMaxW > 0) {
        css += 'white-space:normal; overflow-wrap:break-word; word-break:break-word; max-width:' + wrapMaxW.toFixed(0) + 'px;';
      } else {
        css += 'white-space:nowrap;';
      }
      d.style.cssText = css;
      div.appendChild(d);
      return d;
    };

    const kTab = (key) => (gs[key] || { c1: '#ffffff', c3: '#000000', fs: 90, outl: 3, blur: 6, zoom: 1.0, zDur: 100 });

    const applySylStyle = (span, useC1, useC3, useOutl, useBl, useZoom, useFs) => {
      span.style.color = useC1;
      span.style.fontSize = useFs + 'px';
      span.style.transform = 'scale(' + useZoom + ')';
      span.style.textShadow = deepGlow
        ? buildDeepGlow(useOutl, useBl, useC3, useStroke)
        : buildShadow(useOutl, useBl, useC3, useStroke);
      if (useStroke && useOutl > 0) {
        span.style.webkitTextStroke = Math.max(useOutl, 1) + 'px ' + useC3;
        span.style.paintOrder = 'stroke fill';
      }
    };

    // Cỡ chữ hiệu dụng CHUNG cho cả 3 tab karaoke (luôn dùng gs.fontSize vì đã gộp về cỡ chữ chung)
    const karaFs = (k, fallback) => {
      const raw = (gs.fontSize != null && gs.fontSize > 0) ? gs.fontSize : (fallback || 70);
      // Cùng floor TỶ LỆ theo chiều cao khung video như fs chính (xem renderAssCue) để
      // chữ karaoke proportional + đọc được với .ass 4K (không bé xíu, không phình).
      const minFs = Math.max(6, (State.subOverlayHeight || 0) * 0.025);
      return Math.max(minFs, raw * scaleH * customResize * textZoom * ((gs.fontScale != null ? gs.fontScale : 100) / 100));
    };
    const karaOutl = (k, fallback) => Math.max(0, ((k && k.outl != null) ? Number(k.outl) : fallback)) * scaleH;
    // Khi ở tab "Use Style": karaoke lấy cỡ chữ theo từng style trong file (baseFs = st.fontSize),
    // độc lập với gs.fontSize. Khi ở tab "Use Global": dùng gs.fontSize.
    const useStyleKaraFs = (k, fallback) => {
      // isO → dùng baseFs (đã được set = st.fontSize ở dòng 1610),
      // ngược lại dùng gs.fontSize (bảng karaoke tabs bên Use Global).
      const raw = isO ? (baseFs || masterFs) : ((gs.fontSize != null && gs.fontSize > 0) ? gs.fontSize : (fallback || 70));
      const minFs = Math.max(6, (State.subOverlayHeight || 0) * 0.025);
      return Math.max(minFs, raw * scaleH * customResize * textZoom * ((gs.fontScale != null ? gs.fontScale : 100) / 100));
    };
    // Giá trị màu/viền của style trong file (.ass) — dùng cho karaoke ở tab "Use Style".
    const stC1 = (isO && st.color1) || c1;
    const stC2 = (isO && st.color2) || stC1;
    const stC3 = (isO && st.color3) || c3;
    const stOutl = (st.outlineWidth != null ? Number(st.outlineWidth) : 0) * scaleH;
    const stBlur = ((st.blur != null ? Number(st.blur) : 0) || 2) * scaleH;
    const kActiveC1 = (gs.kActive && gs.kActive.c1) || '#ffffff';
    const kActiveC3 = (gs.kActive && gs.kActive.c3) || '#ff2d55';
    const kActiveOutl = karaOutl(gs.kActive, 3);
    const kActiveBlur = ((gs.kActive && gs.kActive.blur != null) ? Number(gs.kActive.blur) : 6) * scaleH;
    const kActiveZoom = (gs.kActive && gs.kActive.zoom != null) ? Number(gs.kActive.zoom) : 1.1;

    // ===== KARAOKE + HIỆU ỨNG (ưu tiên effect trước) =====
    const karaEff = (gs.specialEffect && gs.specialEffect !== 'none') ? gs.specialEffect : null;
    let _karaCharIdx = 0;

    // Áp hiệu ứng per-âm-tiết lên span (giữ zoom + thời điểm hát). Mirror extension addChar.
    const applyEffToKaraSyl = (span, eff, txt, useC1, useC3, useOutl, useBl, useZoom) => {
      const txt2 = txt || '';
      span.style.transform = 'scale(' + useZoom + ')';
      if (eff === 'rainbow_outline') {
        const speedMul = effSpeed('rainbow_outline', 1) * 0.8;
        const hue = ((State.subsFrame * speedMul) + (_karaCharIdx * 15)) % 360;
        span.style.color = '#ffffff';
        if (useOutl > 0) { span.style.textShadow = effShadow(useOutl, useBl, '#ff0000'); span.style.filter = 'hue-rotate(' + hue + 'deg)'; }
      } else if (eff === 'rainbow_outline_rgb') {
        span.style.color = '#ffffff';
        span.style.webkitTextStroke = 'none';
        const speedMul = effSpeed('rainbow_outline_rgb', 1) * 1.2;
        const charShift = (200 - ((State.subsFrame * speedMul) % 200) + _karaCharIdx * 5) % 200;
        if (useOutl > 0) {
          span.style.background = 'linear-gradient(90deg,#ff0000,#ff7f00,#ffff00,#00ff00,#0000ff,#4b0082,#9400d3,#ff0000)';
          span.style.backgroundSize = '200% auto';
          span.style.backgroundPosition = charShift + '% 50%';
          span.style.webkitBackgroundClip = 'text'; span.style.backgroundClip = 'text';
          span.style.color = 'transparent';
          span.style.webkitTextStroke = Math.max(useOutl, 1) * 2 + 'px transparent';
          span.style.paintOrder = 'stroke fill';
          span.style.textShadow = effShadow(useOutl, useBl, 'transparent');
        }
      } else if (eff === 'rainbow_text') {
        const speedMul = effSpeed('rainbow_text', 1) * 1.2;
        const lineShift = 200 - ((State.subsFrame * speedMul) % 200);
        if (useOutl > 0) span.style.textShadow = effShadow(useOutl, useBl, useC3);
        span.style.background = 'linear-gradient(90deg,#ff0000,#ff7f00,#ffff00,#00ff00,#0000ff,#4b0082,#9400d3,#ff0000)';
        span.style.backgroundSize = '200% auto';
        span.style.backgroundPosition = lineShift + '% 50%';
        span.style.webkitBackgroundClip = 'text'; span.style.backgroundClip = 'text';
        span.style.color = 'transparent';
        span.style.webkitTextFillColor = 'transparent';
      } else if (eff === 'sine_wave') {
        span.style.color = useC1;
        span.style.textShadow = effShadow(useOutl, useBl, useC3);
        const amp = (gs.sineWaveAmplitude != null ? gs.sineWaveAmplitude : 2);
        const speed = effSpeed('sine_wave', 8) * 0.3;
        const yOff = Math.sin(effT() * speed + _karaCharIdx * 0.5) * -amp;
        span.style.transform = 'scale(' + useZoom + ') translateY(' + yOff + 'px)';
      } else if (eff === 'shine_sweep' || eff === 'water_reflection' || eff === 'typewriter' ||
                 eff === 'float_hover' || eff === 'breathe' || eff === 'jello' || eff === 'pulse' || eff === 'shake') {
        span.style.color = useC1;
        span.style.textShadow = effShadow(useOutl, useBl, useC3);
      } else if (eff === 'split_color') {
        span.style.color = 'transparent';
        span.style.textShadow = effShadow(useOutl, useBl, useC3);
        span.style.background = 'linear-gradient(180deg, #ffffff 0%, #ffffff 50%, #4488ff 50%, #4488ff 100%)';
        span.style.webkitBackgroundClip = 'text'; span.style.backgroundClip = 'text';
      } else if (eff === 'retro_80s') {
        span.style.color = '#ff44ff';
        span.style.textShadow = ['2px 2px 0 #00ffff','4px 4px 0 #00ffff','6px 6px 0 #00ffff','8px 8px 0 #00ffff','10px 10px 0 #00ffff', '0 0 ' + Math.max(useBl, 2) + 'px #ff44ff'].join(',');
        span.style.fontWeight = 'bold';
      } else if (eff === 'golden') {
        span.style.color = 'transparent';
        span.style.textShadow = effShadow(useOutl, useBl, '#8b6914');
        span.style.background = 'linear-gradient(180deg, #d4a017 0%, #fff8dc 30%, #d4a017 50%, #b8860b 70%, #d4a017 100%)';
        span.style.webkitBackgroundClip = 'text'; span.style.backgroundClip = 'text';
      } else if (eff === 'd3d_block') {
        const shadows = [];
        for (let i = 1; i <= 4; i++) shadows.push(i + 'px ' + i + 'px 0 ' + useC3);
        span.style.color = useC1;
        span.style.textShadow = shadows.join(',');
      } else if (eff === 'glow_pulse') {
        const speed = effSpeed('glow_pulse', 5) * 0.08;
        const breathe = 0.5 + Math.sin(effT() * speed) * 0.5;
        const pulseBlur = Math.max(0, useBl * breathe);
        const pulseOw = Math.max(0, useOutl * (0.5 + breathe * 0.5));
        span.style.color = useC1;
        span.style.textShadow = effShadow(pulseOw, pulseBlur, useC3);
      } else {
        span.style.color = useC1;
        span.style.textShadow = effShadow(useOutl, useBl, useC3);
      }
      _karaCharIdx += txt2.length;
    };

    const karaEffText = (s) => (s === ' ' ? '\u00A0' : s);

    // Áp hiệu ứng mức cả dòng lên lineDiv (đã chứa các span âm tiết).
    const applyKaraLineEffect = (lineDiv, eff, lineText) => {
      if (!eff) return;
      if (eff === 'shine_sweep') {
        const wrapper = document.createElement('span');
        wrapper.style.cssText = 'display:inline-block;position:relative;white-space:pre;';
        while (lineDiv.firstChild) wrapper.appendChild(lineDiv.firstChild);
        lineDiv.appendChild(wrapper);
        const speed = effSpeed('shine_sweep', 4) * 0.08;
        const pos = ((State.subsFrame * speed * 100) % 200) - 50;
        const shine = document.createElement('div');
        shine.textContent = lineText;
        shine.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;color:#fff;pointer-events:none;white-space:pre;z-index:10;text-shadow:none;-webkit-mask-image:linear-gradient(90deg,transparent 28%,#000 48%,#000 52%,transparent 72%);-webkit-mask-size:200% auto;-webkit-mask-position:' + pos + '% 50%;mask-image:linear-gradient(90deg,transparent 28%,#000 48%,#000 52%,transparent 72%);mask-size:200% auto;mask-position:' + pos + '% 50%;';
        wrapper.appendChild(shine);
      } else if (eff === 'float_hover') {
        const speed = effSpeed('float_hover', 5) * 0.1;
        const yOff = Math.sin(effT() * speed) * 8;
        lineDiv.style.transform = 'translateY(' + yOff + 'px)';
      } else if (eff === 'breathe') {
        const speed = effSpeed('breathe', 3) * 0.06;
        const scale = 1 + Math.sin(effT() * speed) * 0.05;
        lineDiv.style.transform = 'scale(' + scale + ')';
      } else if (eff === 'jello') {
        const age = (State.subsFrame || 0) % 60;
        let scaleX = 1, scaleY = 1;
        if (age < 12) { const t = age / 12; scaleX = 1 - Math.sin(t * Math.PI * 2) * 0.15 * (1 - t); scaleY = 1 + Math.sin(t * Math.PI * 2) * 0.1 * (1 - t); }
        else { const t = effT(); scaleX = 1 + Math.sin(t * 2) * 0.01; scaleY = 1 - Math.sin(t * 2) * 0.005; }
        lineDiv.style.transform = 'scale(' + scaleX + ', ' + scaleY + ')';
      } else if (eff === 'pulse') {
        const t = effT();
        const phase = t % (Math.PI * 2);
        let scale = 1;
        if (phase < 0.15) scale = 1 + 0.08;
        else if (phase < 0.3) scale = 1 - 0.02;
        else if (phase < 0.45) scale = 1 + 0.05;
        lineDiv.style.transform = 'scale(' + scale + ')';
      } else if (eff === 'shake') {
        const intensity = effSpeed('shake', 8) * 0.15;
        const dx = (Math.random() - 0.5) * intensity * 2;
        const dy = (Math.random() - 0.5) * intensity * 2;
        lineDiv.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
      } else if (eff === 'glitch') {
        const speed = effSpeed('glitch', 5) * 0.05;
        const glitchFrame = Math.sin(effT() * speed);
        const isGlitch = Math.abs(glitchFrame) > 0.85;
        if (isGlitch) {
          const glitchRange = glitchFrame * 6;
          const rDiv = document.createElement('div');
          rDiv.style.cssText = 'position:absolute;left:' + glitchRange + 'px;top:0;color:#ff0000;opacity:0.6;z-index:1;pointer-events:none;white-space:pre;';
          rDiv.textContent = lineText;
          lineDiv.appendChild(rDiv);
          const gDiv = document.createElement('div');
          gDiv.style.cssText = 'position:absolute;left:' + (-glitchRange) + 'px;top:0;color:#00ff00;opacity:0.6;z-index:1;pointer-events:none;white-space:pre;';
          gDiv.textContent = lineText;
          lineDiv.appendChild(gDiv);
        }
      } else if (eff === 'ghosting') {
        lineDiv.style.position = 'relative';
        const speed = effSpeed('ghosting', 3) * 0.08;
        const t = effT() * speed;
        const offX = Math.sin(t) * 15;
        const offY = Math.cos(t * 0.7) * 8;
        const g1 = document.createElement('div');
        g1.style.cssText = 'position:absolute;left:' + offX + 'px;top:' + offY + 'px;color:' + c1 + ';opacity:0.2;z-index:1;filter:blur(3px);pointer-events:none;white-space:pre;';
        g1.textContent = lineText;
        lineDiv.appendChild(g1);
        const g2 = document.createElement('div');
        g2.style.cssText = 'position:absolute;left:' + (-offX * 0.6) + 'px;top:' + (-offY * 0.6) + 'px;color:' + c1 + ';opacity:0.15;z-index:1;filter:blur(5px);pointer-events:none;white-space:pre;';
        g2.textContent = lineText;
        lineDiv.appendChild(g2);
      } else if (eff === 'water_reflection') {
        const ref = document.createElement('div');
        ref.textContent = lineText;
        ref.style.cssText = 'color:' + c1 + ';text-shadow:' + effShadow(ow, bl, c3) + ';transform:scaleY(-1);opacity:0.35;filter:blur(2px);margin-top:4px;pointer-events:none;white-space:pre;';
        lineDiv.appendChild(ref);
      } else if (eff === 'typewriter') {
        const speed = effSpeed('typewriter', 10) * 0.03;
        const timeElapsedMs = Math.max(0, nowMs);
        const charCount = Math.min(Math.floor(timeElapsedMs / (200 / speed)), lineText.length);
        let shown = 0;
        Array.from(lineDiv.children).forEach((child) => {
          const tl = child.textContent || '';
          if (shown >= charCount) { child.style.display = 'none'; return; }
          shown += tl.length;
        });
      }
    };

    if (groups) {
      _karaCharIdx = 0;
      groups.forEach((g, li) => {
        const lineDiv = makeLineDiv(baseY + li * lineSpacing);
        applyBox(lineDiv);
        if (g.syllables && g.syllables.length) {
          // Chuyển mọi dấu cách trong âm tiết sang NBSP (\u00A0): span dùng
          // display:inline-block nên CSS sẽ collapse trailing/leading space
          // ở biên của inline-block → mất dấu cách giữa các từ. NBSP không bị
          // collapse nên dấu cách luôn hiển thị đúng (giống Aegisub/libass).
          // marginRight (letterSpacing) CHỈ áp khi âm tiết kết thúc bằng dấu
          // cách (= ranh giới từ): các âm tiết trong cùng 1 từ (vd "yu"+"me"
          // không có space) phải dính liền nhau đúng theo file ass.
          const sylDisplay = (s) => String(s == null ? '' : s).replace(/ /g, '\u00A0');
          // autoWrap: gộp các âm tiết cùng từ (không space) vào 1 word-wrap
          // span nowrap để browser chỉ ngắt dòng ở ranh giới TỪ, không ngắt giữa từ.
          let wordWrap = null;
          g.syllables.forEach((syl, sylIdx) => {
            const span = document.createElement('span');
            span.textContent = sylDisplay(syl.text);
            span.style.whiteSpace = 'nowrap';
            span.style.display = 'inline-block';
            if (letterSpacing > 0 && sylIdx < g.syllables.length - 1 && /\s$/.test(syl.text)) span.style.marginRight = letterSpacing + 'px';
            let useC1, useC3, useOutl, useBl, useFs = fs, useZoom = 1;
            const active = nowMs >= syl.start && nowMs < syl.start + syl.dur;
            if (active) {
              // Âm tiết đang hát -> tab kActive
              if (isO) {
                // Use Style: màu chữ, màu viền + độ zoom theo tab Active bên Use Global;
                // cỡ chữ vẫn theo style trong file.
                useC1 = kActiveC1;
                useC3 = kActiveC3;
                useOutl = kActiveOutl;
                useBl = kActiveBlur;
                useFs = useStyleKaraFs(null, baseFs);
                const sEl = nowMs - syl.start;
                const sRem = (syl.start + syl.dur) - nowMs;
                const zDur = Number((gs.kActive && gs.kActive.zDur) || 100);
                const zoomMax = kActiveZoom;
                if (sEl < zDur) useZoom = 1 + (zoomMax - 1) * (sEl / zDur);
                else if (sRem < zDur) useZoom = 1 + (zoomMax - 1) * (sRem / zDur);
                else useZoom = zoomMax;
              } else {
                const k = kTab('kActive');
                useC1 = k.c1 || '#ffffff';
                useC3 = k.c3 || '#ff2d55';
                useOutl = karaOutl(k, 3);
                useBl = (Number(k.blur) != null ? Number(k.blur) : 6) * scaleH;
                useFs = karaFs(k, baseFs);
                const sEl = nowMs - syl.start;
                const sRem = (syl.start + syl.dur) - nowMs;
                const zDur = Number(k.zDur) || 100;
                const zoomMax = Number(k.zoom) || 1.1;
                if (sEl < zDur) useZoom = 1 + (zoomMax - 1) * (sEl / zDur);
                else if (sRem < zDur) useZoom = 1 + (zoomMax - 1) * (sRem / zDur);
                else useZoom = zoomMax;
              }
            } else if (nowMs >= syl.start + syl.dur) {
              // Đã hát xong -> kPost (mờ dần)
              if (isO) {
                // Use Style: màu chữ/viền + cỡ chữ lấy theo style trong file
                useC1 = stC1;
                useC3 = stC3;
                useOutl = stOutl;
                useBl = stBlur;
                useFs = useStyleKaraFs(null, baseFs);
                useZoom = 0.92;
              } else {
                const k = kTab('kPost');
                useC1 = k.c1 || c1;
                useC3 = k.c3 || c3;
                useOutl = karaOutl(k, ow);
                useBl = (Number(k.blur) != null ? Number(k.blur) : 6) * scaleH;
                useFs = karaFs(k, baseFs);
                const zoomPost = Number(k.zoom) || 1.0;
                useZoom = zoomPost < 1 ? zoomPost : 0.92;
              }
            } else {
              // Chưa hát -> kPre: Use Style dùng màu thứ cấp 2c của style (karaoke chưa hát)
              if (isO) {
                useC1 = stC2;
                useC3 = stC3;
                useOutl = stOutl;
                useBl = stBlur;
                useFs = useStyleKaraFs(null, baseFs);
                useZoom = 1.0;
              } else {
                const k = kTab('kPre');
                useC1 = k.c1 || c1;
                useC3 = k.c3 || c3;
                useOutl = karaOutl(k, ow);
                useBl = (Number(k.blur) != null ? Number(k.blur) : 6) * scaleH;
                useFs = karaFs(k, baseFs);
                useZoom = Number(k.zoom) || 1.0;
              }
            }
            // autoWrap: bỏ space cuối âm tiết ra khỏi span → space thật nằm
            // giữa các wordWrap để vừa hiển thị khoảng trắng vừa là break
            // opportunity (inline-block không có break gap giữa các span).
            const disp = (wrapMaxW > 0 && /\s$/.test(syl.text))
              ? sylDisplay(syl.text.replace(/\s+$/, ''))
              : sylDisplay(syl.text);
            if (karaEff) {
              span.textContent = karaEffText(disp);
              applyEffToKaraSyl(span, karaEff, disp, useC1, useC3, useOutl, useBl, useZoom);
            } else {
              span.textContent = disp;
              applySylStyle(span, useC1, useC3, useOutl, useBl, useZoom, useFs);
            }
            if (wrapMaxW > 0) {
              // autoWrap: span âm tiết chui vào wordWrap (nowrap) để không bị
              // ngắt giữa từ; khi gặp âm tiết kết thúc bằng space → đóng từ,
              // browser mới được phép ngắt dòng tại ranh giới từ đó.
              if (!wordWrap) {
                wordWrap = document.createElement('span');
                wordWrap.style.whiteSpace = 'nowrap';
                wordWrap.style.display = 'inline-block';
              }
              wordWrap.appendChild(span);
              if (/\s$/.test(syl.text)) {
                lineDiv.appendChild(wordWrap);
                // Space thật (not NBSP) giữa các wordWrap: hiển thị khoảng trắng
                // + tạo break opportunity để xếp chữ xuống dòng tại ranh giới từ.
                lineDiv.appendChild(document.createTextNode(' '));
                wordWrap = null;
              }
            } else {
              lineDiv.appendChild(span);
            }
          });
          // Nếu từ cuối không kết thúc bằng space (vd "light") → flush wordWrap còn lại
          if (wordWrap) {
            lineDiv.appendChild(wordWrap);
            wordWrap = null;
          }
          // Hiệu ứng mức cả dòng (transform / overlay) — ưu tiên effect trước.
          if (karaEff) applyKaraLineEffect(lineDiv, karaEff, g.line);
        } else {
          lineDiv.textContent = g.line;
          if (karaEff) applyKaraLineEffect(lineDiv, karaEff, g.line);
        }
      });
    } else {
      // ---- Non-karaoke: áp dụng kPre style nếu Use Global; hoặc hiệu ứng đặc biệt nếu bật ----
      const kPre = useGlobal ? kTab('kPre') : null;
      const eff = (gs.specialEffect && gs.specialEffect !== 'none') ? gs.specialEffect : null;
      (cue.rawLines || []).forEach((ln, li) => {
        const lineDiv = makeLineDiv(baseY + li * lineSpacing);
        applyBox(lineDiv);
        const plain = String(ln).replace(/\{[^}]*\}/g, ' ').replace(/\\h/g, ' ');

        if (eff) {
          // Hiệu ứng đặc biệt: lineDiv giữ vị trí/cỡ chữ, nội dung nằm trong spanWrap.
          if (eff === 'sine_wave') lineDiv.style.whiteSpace = 'pre';
          const spanWrap = document.createElement('span');
          spanWrap.style.display = 'inline-block';
          if (wrapMaxW > 0) spanWrap.style.maxWidth = '100%';
          spanWrap.style.fontSize = fs + 'px';
          renderAssEffect(spanWrap, eff, plain, ow, bl, c3, c1, nowMs);
          lineDiv.appendChild(spanWrap);
          return;
        }

        lineDiv.textContent = plain;
        // Khi Use Global, kPre là "trạng thái chữ" mặc định — áp dụng màu/viền/blur/cỡ
        if (kPre) {
          const kC1 = kPre.c1 || c1;
          const kC3 = kPre.c3 || c3;
          const kOutl = karaOutl(kPre, ow);
          const kBl = (Number(kPre.blur) != null ? Number(kPre.blur) : bl / scaleH) * scaleH;
          const kFs = karaFs(kPre, baseFs);
          if (kFs !== fs) lineDiv.style.fontSize = kFs + 'px';
          lineDiv.style.color = kC1;
          lineDiv.style.textShadow = deepGlow
            ? buildDeepGlow(kOutl, kBl, kC3, useStroke)
            : buildShadow(kOutl, kBl, kC3, useStroke);
          if (useStroke && kOutl > 0) {
            lineDiv.style.webkitTextStroke = Math.max(kOutl, 1) + 'px ' + kC3;
            lineDiv.style.paintOrder = 'stroke fill';
          }
        }
      });
    }
    return div;
  }





  // "h:mm:ss.cc" -> seconds (float)
  function parseAssTime(str) {
    const m = String(str).trim().match(/^(\d+):(\d{1,2}):(\d{1,2})[.:](\d{1,3})$/);
    if (!m) return null;
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const sec = parseInt(m[3], 10);
    const cs = parseInt(m[4].padEnd(3, '0').slice(0, 3), 10);
    return h * 3600 + min * 60 + sec + cs / 1000;
  }

  // Loại bỏ tag ASS {\\...} và {\\k...}
  function cleanAssText(text) {
    return String(text || '')
      .replace(/\{[^}]*\}/g, ' ')   // bỏ mọi tag {\\...} (thay bằng khoảng trắng để giữ word-boundary)
      .replace(/\{\\/g, ' ')         // dự phòng
      .replace(/\s+/g, ' ')
      .trim();
  }


  /* ──────────────────────────────────────────────────────
     7. YOUTUBE IFrame PLAYER
     ────────────────────────────────────────────────────── */
  // Được gọi bởi YouTube IFrame API khi sẵn sàng (giữ trống — ta dùng iframe tĩnh + postMessage)
  window.onYouTubeIframeAPIReady = function () {
    State.youtubeReady = true;
    _ytApiLoading = false;
    ytInitIframe();
  };

  // Không cần nạp script YouTube IFrame API nữa (dùng iframe trực tiếp)
  let _ytApiLoading = false;
  function loadYouTubeApi() {
    // Đã có <script src="https://www.youtube.com/iframe_api"> trong head; không làm gì thêm
    return;
  }

  // Player YT đã sẵn sàng -> mở khóa này để an toàn gọi loadVideoById
  function onYtPlayerReady() {
    ytInitIframe();
  }

  function loadCurrentVideo(ytid) {
    return loadYtVideo(ytid);
  }

  // ──────────────────────────────────────────────────────
  // YouTube embed iframe (direct iframe + postMessage)
  // ──────────────────────────────────────────────────────

  // Khoi tao iframe YouTube (co san trong index.html), chi can set src khi can
  function ytInitIframe() {
    const iframe = document.getElementById('ytPlayer');
    if (!iframe) return false;
    State.ytPlayer = iframe;
    State.ytReady = true;
    // Neu co bai hat dang cho -> load luon
    if (State.pendingVideoId) {
      const vid = State.pendingVideoId;
      State.pendingVideoId = null;
      loadYtVideo(vid);
    } else if (State.pendingPlay) {
      const song = State.pendingPlay;
      State.pendingPlay = null;
      playSong(song);
    }
    return true;
  }

  // Gui lenh dieu khien den YouTube iframe qua postMessage
  function ytCmd(func, ...args) {
    const iframe = State.ytPlayer;
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  }

  // Dang ky lang nghe su kien tu YouTube iframe (infoDelivery, onStateChange)
  function ytListen() {
    const iframe = State.ytPlayer;
    if (!iframe || !iframe.contentWindow) return;
    try {
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'ytPlayer' }), '*');
    } catch (_e) { /* ignore */ }
  }

  // Tai va phat video YouTube tren iframe tĩnh
  function loadYtVideo(ytid) {
    const iframe = State.ytPlayer;
    if (!iframe) return false;
    // Reset trang thai cu
    State.ytCurrentTime = 0;
    State.ytPlayerState = -1;
    State.ytVideoPaused = true;
    const ph = $('#playerPlaceholder');
    if (ph) ph.classList.add('hidden');
    const controlsParam = State.ytControlsEnabled ? 'controls=1' : 'controls=0';
    const url = 'https://www.youtube.com/embed/' + ytid +
      '?rel=0&modestbranding=1&playsinline=1&enablejsapi=1&autoplay=1&' + controlsParam + '&origin=' + encodeURIComponent(window.location.origin);
    iframe.src = url;
    State.ytReady = true;
    // YouTube co the tu dong phat (autoplay=1) ngay sau khi set src -> khoi tao estimated time ngay
    State.ytVideoStartTime = Date.now();
    State.ytVideoStartOffset = 0;
    State.ytVideoPaused = false;
    // Dang ky lang nghe su kien sau khi iframe da co src (tranh gui den iframe trong trang)
    iframe.onload = () => { setTimeout(ytListen, 300); };
    // Yeu cap nhat thoi gian tu YouTube moi 300ms
    stopYtTimeInterval();
    State._ytTimeInterval = setInterval(ytRequestTime, 300);
    return true;
  }

  // Bat/tat dieu khien mac dinh cua YouTube (controls=1/0).
  // Luu y: gan lai iframe.src se reload YouTube iframe (video co the bat dau lai tu dau).
  function toggleYtControls(enable) {
    State.ytControlsEnabled = !!enable;
    if (!State.ytPlayer || !State.currentSong) return;
    const iframe = State.ytPlayer;
    const ytid = State.currentSong.youtube_id;
    if (!ytid) return;
    const controlsParam = State.ytControlsEnabled ? 'controls=1' : 'controls=0';
    const url = 'https://www.youtube.com/embed/' + ytid +
      '?rel=0&modestbranding=1&playsinline=1&enablejsapi=1&autoplay=1&' + controlsParam + '&origin=' + encodeURIComponent(window.location.origin);
    iframe.src = url;
    State.ytReady = true;
    iframe.onload = () => { setTimeout(ytListen, 300); };
    stopYtTimeInterval();
    State._ytTimeInterval = setInterval(ytRequestTime, 300);
    const btn = $('#subYtControlsToggle');
    if (btn) btn.textContent = State.ytControlsEnabled ? 'YT 🔊' : 'YT 🔇';
    savePlayerPrefs();
  }

  // Phat video (goi sau khi iframe da co src)
  function ytPlay() {
    State.ytVideoPaused = false;
    State.ytVideoStartTime = Date.now();
    State.ytVideoStartOffset = State.ytCurrentTime;
    ytCmd('playVideo');
  }

  // Tam dung video
  function ytPause() {
    State.ytVideoPaused = true;
    if (State.ytVideoStartTime) {
      State.ytVideoStartOffset = State.ytVideoStartOffset + (Date.now() - State.ytVideoStartTime) / 1000;
      State.ytVideoStartTime = 0;
    }
    ytCmd('pauseVideo');
  }

  // Tua den giay giay
  function ytSeekTo(sec) {
    State.ytCurrentTime = sec;
    State.ytVideoPaused = false;
    State.ytVideoStartTime = Date.now();
    State.ytVideoStartOffset = sec;
    ytCmd('seekTo', sec, true);
  }

  // Lay thoi gian hien tai. Luon tra ve estimated time tien dien dua tren Date.now()
  // neu video da bat dau (ytVideoStartTime da duoc gan). Neu chua co start time,
  // tra ve State.ytCurrentTime (cap nhat tu infoDelivery cua YouTube).
  function ytGetCurrentTime() {
    if (State.ytVideoStartTime) {
      return State.ytVideoStartOffset + (Date.now() - State.ytVideoStartTime) / 1000;
    }
    return State.ytCurrentTime;
  }

  // Bat buoc cap nhật estimated time ngay khi co thong tin tu YouTube infoDelivery,
  // tranh truong trang th video dang chay nhung ytVideoStartTime bi reset.
  function syncYtTimeFromInfoDelivery(ct) {
    if (ct != null && !isNaN(ct) && ct >= 0) {
      State.ytCurrentTime = ct;
      if (!State.ytVideoStartTime) {
        // Chua co estimated time -> khoi tao tu thoi gian YouTube bao
        State.ytVideoStartTime = Date.now();
        State.ytVideoStartOffset = ct;
        State.ytVideoPaused = false;
      }
    }
  }

  // Xu ly su kien tu YouTube iframe (infoDelivery, onStateChange)
  window.addEventListener('message', (e) => {
    if (!e.data) return;
    let data;
    try { data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (_e) { return; }
    if (!data || data.event !== 'infoDelivery' && data.event !== 'onStateChange') return;
    // YouTube khong gui target, chi kiem tra event
    if (data.event === 'infoDelivery') {
      const ct = data.currentTime != null ? data.currentTime : (data.info && data.info.currentTime != null ? data.info.currentTime : 0);
      syncYtTimeFromInfoDelivery(ct);
      // Sync offset tu infoDelivery de tranh drift khi video dang chay (chi sync neu chenh lech nho)
      if (!State.ytVideoPaused && State.ytVideoStartTime) {
        const estimated = State.ytVideoStartOffset + (Date.now() - State.ytVideoStartTime) / 1000;
        const diff = Math.abs(ct - estimated);
        if (diff < 1.0) {
          State.ytVideoStartOffset = ct - (Date.now() - State.ytVideoStartTime) / 1000;
        }
      }
      // Cập nhật phụ đề ngay khi YouTube gửi thời gian mới (mỗi ~300ms),
      // tránh phụ đề đơ giữa chừng nếu requestAnimationFrame bị trình duyệt ngắt.
      if (State.subsEnabled) updateCurrentSubtitle();
      // Lưu thời luong video neu YouTube gui duoc
      const dur = data.duration != null ? data.duration : (data.info && data.info.duration != null ? data.info.duration : 0);
      if (dur && dur > 0) State.ytDuration = dur;
      // Cap nhat thanh tien trinh ngay khi co thong tin thoi gian moi (khong phu thuoc vao RAF hoac phu de)
      try { updateVideoProgress(); } catch (_e) {}
      if (data.playerState !== undefined) handleYtStateChange(data.playerState);
      else if (data.info && data.info.playerState !== undefined) handleYtStateChange(data.info.playerState);
    } else if (data.event === 'onStateChange') {
      handleYtStateChange(data.data || data.playerState || (data.info && (data.info.data || data.info.playerState)));
    }
  });

  function handleYtStateChange(state) {
    if (state == null) return;
    const st = Number(state);
    State.ytPlayerState = st;
    if (st === 1) { // PLAYING
      State.ytVideoPaused = false;
      State.ytVideoStartTime = Date.now();
      State.ytVideoStartOffset = State.ytCurrentTime;
      startSubtitleTicker();
      updatePlayerControlsUI();
    } else if (st === 2 || st === 3) { // PAUSED / BUFFERING
      updatePlayerControlsUI();
      if (st === 2) {
        State.ytVideoPaused = true;
        // Dừng ticker khi pause để phụ đề FREEZE đúng khung hình pause,
        // không chạy trôi theo thời gian thực. Vẽ ngay khung hình pause.
        stopSubtitleTicker();
        updateCurrentSubtitle();
      }
    } else if (st === 0) { // ENDED
      State.ytVideoPaused = true;
      hideSubtitleOverlay();
      stopSubtitleTicker();
      stopYtTimeInterval();
      if (State.repeat && State.currentSong) {
        setTimeout(() => playSong(State.currentSong), 600);
        return;
      }
      if (State.autoNext) {
        const next = pickNextSong();
        if (next) setTimeout(() => playSong(next), 1200);
      }
    } else if (st === 5) { // CUED
      State.ytVideoPaused = true;
      updatePlayerControlsUI();
    }
  }

  function stopYtTimeInterval() {
    if (State._ytTimeInterval) { clearInterval(State._ytTimeInterval); State._ytTimeInterval = null; }
  }

  // Yeu cap nhat thoi gian hien tai tu YouTube moi 300ms (de co infoDelivery lien tuc)
  function ytRequestTime() {
    const iframe = State.ytPlayer;
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'getCurrentTime' }), '*');
  }

  // Giu ten ham cu de khong lam loi cac goi o khac neu co
  function ensureYtPlayer() {
    return ytInitIframe();
  }

  // Nút phóng to video full màn hình (dùng Fullscreen API trên khung video-wrap)
  // Trên điện thoại: vào fullscreen trước, rồi ép xoay ngang (landscape) bằng
  // Screen Orientation API (Android Chrome, iOS 16.4+). Thoát fullscreen →.unlock.
  function toggleVideoFullscreen() {
    const wrap = $('.video-wrap');
    if (!wrap) return;
    if (!document.fullscreenElement) {
      const doEnter = () => {
        if (wrap.requestFullscreen) wrap.requestFullscreen();
        else if (wrap.webkitRequestFullscreen) wrap.webkitRequestFullscreen(); // Safari
        else toast('Trình duyệt không hỗ trợ fullscreen.', 'warning');
      };
      doEnter();
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      // Thử mở khoá hướng (về tự do) khi thoát fullscreen
      try {
        const so = screen.orientation || (window.screen && window.screen.orientation);
        if (so && typeof so.unlock === 'function') so.unlock();
      } catch (_e) { /* ignore */ }
    }
  }

  // Sau khi vào fullscreen → cố gắng ép xoay ngang (landscape) trên mobile
  function lockLandscapeOnFullscreen() {
    try {
      const so = screen.orientation || (window.screen && window.screen.orientation);
      if (so && typeof so.lock === 'function' && so.type && so.type.indexOf('landscape') < 0) {
        so.lock('landscape').catch(() => { /* trình duyệt có thể không cho phép lock */ });
      }
    } catch (_e) { /* ignore */ }
  }

  function updateVideoFsIcon() {
    const fsBtn = $('#videoFullscreenBtn');
    const pcFsBtn = $('#pcSubsFsBtn');
    const fs = !!document.fullscreenElement;
    if (fsBtn) {
      fsBtn.classList.toggle('active', fs);
      fsBtn.setAttribute('aria-label', fs ? 'Thoát toàn màn hình' : 'Phóng to video');
      fsBtn.setAttribute('title', fs ? 'Thoát toàn màn hình (Esc)' : 'Phóng to video');
      const enterSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
      const exitSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>';
      fsBtn.innerHTML = fs ? exitSvg : enterSvg;
    }
    // Đồng bộ icon cho nút fullscreen trong pc-subs
    if (pcFsBtn) {
      pcFsBtn.classList.toggle('active', fs);
      pcFsBtn.setAttribute('aria-label', fs ? 'Thoát toàn màn hình' : 'Phóng to video');
      pcFsBtn.setAttribute('title', fs ? 'Thoát toàn màn hình (Esc)' : 'Phóng to video');
      const enterSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
      const exitSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>';
      pcFsBtn.innerHTML = fs ? exitSvg : enterSvg;
    }
  }

  // ── Nút fullscreen tự ẩn (cả trong lẫn ngoài fullscreen) ──
  // Chỉ hiện khi rê chuột/chạm gần góc trên khung video hoặc hover lên nút; tự ẩn
  // sau ~2.5s nhàn rỗi. CSS giao diện: vùng .fs-hover-zone có pointer-events:none
  // (để KHÔNG che/muốt click chuột của nút YouTube bên dưới) — JS theo dõi toàn
  // viewport bằng window pointermove để hiện nút khi con trỏ lướt tới vùng trên
  // (không cần zone nhận pointer event) + lắng nghe trên cả khung video cho touch.
  function initVideoFsAutohide() {
    const wrap = $('.video-wrap');
    const btn = $('#videoFullscreenBtn');
    const subBtn = $('#videoSubSettingsBtn2');
    const zone = wrap ? wrap.querySelector('.fs-hover-zone') : null;
    if (!wrap || !btn) return;
    let hideTimer = null;
    const HIDE_MS = 3000;
    const allBtns = [btn, subBtn].filter(Boolean);
    const scheduleHide = () => {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        const anyHover = allBtns.some(b => b && b.matches(':hover'));
        if (!anyHover) {
          allBtns.forEach(b => {
            b.classList.remove('revealed');
            b.classList.add('hiding');
            // .hiding duoc giu nguyen cho den khi reveal() duoc goi (chuot vao video/nut)
          });
        }
      }, HIDE_MS);
    };
    const reveal = () => {
      if (hideTimer) clearTimeout(hideTimer);
      allBtns.forEach(b => {
        b.classList.remove('hiding');
        b.classList.add('revealed');
      });
      scheduleHide();
    };
    // Vùng trên: rê/chạm vào khung video → hiện nút (bao gồm touch trên điện thoại).
    wrap.addEventListener('pointermove', reveal, { passive: true });
    wrap.addEventListener('pointerenter', reveal);
    wrap.addEventListener('pointerdown', reveal, { passive: true });
    // Giữ nút hiển thị khi rê đang nằm trên nút.
    allBtns.forEach(b => {
      b.addEventListener('pointerenter', reveal);
      b.addEventListener('pointerleave', scheduleHide);
    });
    // Dự phòng: theo dõi toàn viewport để bắt trường hợp con trỏ lướt tới vùng trên
    // (vì iframe YouTube "nuốt" con trỏ nên wrap không luôn nhận được sự kiện).
    window.addEventListener('pointermove', (e) => {
      if (!zone) return;
      const r = zone.getBoundingClientRect();
      if (r.height > 0 && e.clientY >= r.top && e.clientY <= r.bottom &&
          e.clientX >= r.left && e.clientX <= r.right) reveal();
    }, { passive: true });
    // Vào fullscreen: hiện cả 2 nút; ra fullscreen: ẩn nút (không bật mãi khi fullscreen).
    const hideNow = () => {
      allBtns.forEach(b => b.classList.remove('revealed', 'hiding'));
      if (hideTimer) clearTimeout(hideTimer);
    };
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement) {
        allBtns.forEach(b => {
          b.classList.remove('hiding');
          b.classList.add('revealed');
        });
        // Sau 3 giây không tương tác → tự ẩn 2 nút trong fullscreen
        scheduleHide();
      } else {
        hideNow();
        // Đưa panel về .player-column khi thoát fullscreen (nếu panel vẫn còn trong .video-wrap)
        const subPanel = $('#subPanel');
        const playerCol = $('.player-column');
        if (subPanel && playerCol && !playerCol.contains(subPanel)) playerCol.appendChild(subPanel);
      }
    });
    document.addEventListener('webkitfullscreenchange', () => {
      if (document.webkitFullscreenElement) {
        allBtns.forEach(b => {
          b.classList.remove('hiding');
          b.classList.add('revealed');
        });
        // Sau 3 giây không tương tác → tự ẩn 2 nút trong fullscreen
        scheduleHide();
      } else {
        hideNow();
        const subPanel = $('#subPanel');
        const playerCol = $('.player-column');
        if (subPanel && playerCol && !playerCol.contains(subPanel)) playerCol.appendChild(subPanel);
      }
    });
  }

  // Chọn bài kế tiếp — tôn trọng chế độ ngẫu nhiên (shuffle)
  function pickNextSong() {
    const curId = State.currentSong && State.currentSong.id;
    // Đang phát file .ass từ kho GitHub → tiến theo danh sách phụ đề .ass
    if (isAssSongId(curId)) {
      const list = getAssPlaylist();
      if (list.length === 0) return null;
      if (State.shuffle) {
        if (list.length === 1) return buildAssSong(list[0]);
        const curName = curId.slice(4);
        let file;
        let guard = 0;
        do { file = list[Math.floor(Math.random() * list.length)]; guard++; } while (file.name === curName && guard < 50);
        return buildAssSong(file);
      }
      const curName = curId.slice(4);
      const idx = list.findIndex((f) => f.name === curName);
      if (idx !== -1 && idx < list.length - 1) return buildAssSong(list[idx + 1]);
      return null; // hết danh sách (không vòng lại)
    }
    const songs = State.songs;
    if (!songs || songs.length === 0) return null;
    const idx = songs.findIndex((s) => s.id === curId);
    if (State.shuffle) {
      // ngẫu nhiên trong danh sách, tránh lặp lại bài đang phát nếu có > 1 bài
      if (songs.length === 1) return songs[0];
      let pick;
      do { pick = songs[Math.floor(Math.random() * songs.length)]; } while (pick.id === curId);
      return pick;
    }
    if (idx !== -1 && idx < songs.length - 1) return songs[idx + 1];
    return null; // hết danh sách (không vòng lại)
  }

  // Lùi về bài trước (vòng lại cuối danh sách nếu đang ở bài đầu)
  function playPrevSong() {
    const curId = State.currentSong && State.currentSong.id;
    // Đang phát file .ass từ kho GitHub → lùi theo danh sách phụ đề .ass
    if (isAssSongId(curId)) {
      const list = getAssPlaylist();
      if (list.length === 0) return;
      const curName = curId.slice(4);
      const idx = list.findIndex((f) => f.name === curName);
      const target = idx > 0 ? list[idx - 1] : list[list.length - 1];
      playAssSub(target);
      return;
    }
    const songs = State.songs;
    if (!songs || songs.length === 0) return;
    const idx = songs.findIndex((s) => s.id === curId);
    if (idx > 0) playSong(songs[idx - 1]);
    else if (idx === 0) playSong(songs[songs.length - 1]);
    else playSong(songs[0]);
  }

  // Sang bài kế tiếp (vòng lại đầu danh sách nếu ở bài cuối) — shuffle thì ngẫu nhiên
  function playNextSong() {
    const curId = State.currentSong && State.currentSong.id;
    // Đang phát file .ass từ kho GitHub → tiến theo danh sách phụ đề .ass
    if (isAssSongId(curId)) {
      const list = getAssPlaylist();
      if (list.length === 0) return;
      if (State.shuffle) { const n = pickNextSong(); if (n) playSong(n); return; }
      const curName = curId.slice(4);
      const idx = list.findIndex((f) => f.name === curName);
      const target = (idx !== -1 && idx < list.length - 1) ? list[idx + 1] : list[0];
      playAssSub(target);
      return;
    }
    const songs = State.songs;
    if (!songs || songs.length === 0) return;
    if (State.shuffle) { const n = pickNextSong(); if (n) playSong(n); return; }
    const idx = songs.findIndex((s) => s.id === curId);
    if (idx !== -1 && idx < songs.length - 1) playSong(songs[idx + 1]);
    else playSong(songs[0]);
  }

  // Bật / tạm dừng (chỉ khi có player và đang phát một video)
  function togglePlay() {
    if (!State.ytPlayer || !State.currentSong) return;
    try {
      if (State.ytPlayerState === 1) { ytPause(); }
      else ytPlay();
      updatePlayerControlsUI();
    } catch (_e) { /* ignore */ }
  }

  const PC_AR_ICON_AUTO = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>';
  const PC_AR_ICON_REPEAT = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><line x1="13" y1="16" x2="13" y2="16"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>';

  function updatePlayerControlsUI() {
    const arBtn = $('#pcAutoRepeat');
    if (arBtn) {
      if (State.repeat) {
        arBtn.classList.add('active');
        arBtn.title = 'Lặp lại bài hiện tại (đang bật)';
        arBtn.setAttribute('aria-label', 'Lặp lại bài hiện tại (đang bật). Bấm để chuyển sang tự động chuyển bài');
        arBtn.innerHTML = PC_AR_ICON_REPEAT;
      } else if (State.autoNext) {
        arBtn.classList.add('active');
        arBtn.title = 'Tự động chuyển bài (đang bật)';
        arBtn.setAttribute('aria-label', 'Tự động chuyển bài (đang bật). Bấm để tắt');
        arBtn.innerHTML = PC_AR_ICON_AUTO;
      } else {
        arBtn.classList.remove('active');
        arBtn.title = 'Lặp lại / Tự động chuyển bài (đang tắt)';
        arBtn.setAttribute('aria-label', 'Lặp lại hoặc tự động chuyển bài. Bấm để bật lặp 1 video');
        arBtn.innerHTML = PC_AR_ICON_AUTO;
      }
    }
    const shfBtn = $('#pcShuffle');
    if (shfBtn) shfBtn.classList.toggle('active', !!State.shuffle);
    const playIcon = $('#pcPlayIcon');
    if (playIcon && State.ytPlayer) {
      let playing = State.ytPlayerState === 1;
      playIcon.innerHTML = playing
        ? '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'
        : '<path d="M8 5v14l11-7z"/>';
    }
  }

  async function playSong(song) {
    if (!song) return;
    State.currentSong = song;
    State.subtitles = [];
    hideSubtitleOverlay();

    // Cập nhật tên video (1 dòng căn giữa dưới thanh điều khiển)
    $('#videoTitle').textContent = song.title || 'Không tên';

    // Highlight trong danh sách
    $$('.song-item').forEach((el) => el.classList.remove('active'));
    const activeEl = $('.song-item[data-id="' + song.id + '"]');
    if (activeEl) activeEl.classList.add('active');

    // Khởi tạo player nếu cần
    if (!ensureYtPlayer()) {
      toast('YouTube player chưa sẵn sàng, thử lại sau giây lát...', 'warning');
      return;
    }

    // Phát video NGAY (không chờ tải phụ đề) — nút tiến/lùi phản hồi tức thì
    try {
      loadYtVideo(song.youtube_id);
      $('#playerPlaceholder').classList.add('hidden');
      const vp = $('#videoProgress');
      if (vp) vp.classList.add('visible');
      toast('Đang phát: ' + (song.title || ''), 'info', 1600);
      // Khởi động ticker phụ đề ngay (không chờ YouTube onStateChange)
      startSubtitleTicker();
      // YouTube có thể chặn autoplay lần đầu -> retry sau 1.5s
      setTimeout(() => ytPlay(), 1500);
    } catch (e) {
      console.error('Lỗi phát video:', e);
      toast('Không thể phát video ' + (song.title || ''), 'error');
      return;
    }

    // Tải & nạp phụ đề .ass ở nền (song song với việc phát video)
    const subFile = matchSubtitleFor(song);
    if (subFile) {
      const applyText = (text) => {
        if (State.currentSong && State.currentSong.id !== song.id) return; // đã chuyển bài khác
        State.rawAssText = text;
        try {
          const parsed = parseAssEngine(text);
          State.subtitles = parsed.subtitles;
          State.styleSettings = parsed.styleSettings;
          State.playResX = parsed.playResX;
          State.playResY = parsed.playResY;
          State.subsEnabled = parsed.subtitles.length > 0; // tự bật phụ đề khi có file .ass
        } catch (_e) { State.subtitles = []; }
        applySubContextChanges(song);
      };
      if (subFile.cached && subFile.text) {
        // file từ Phụ đề Cache (đã có sẵn text trên máy)
        applyText(subFile.text);
        startSubtitleTicker();
      } else {
        // Chưa có content cache → tải từ GitHub (raw.githubusercontent.com — CDN, không giới hạn)
        fetch(subFile.download_url)
          .then((res) => (res.ok ? res.text() : Promise.reject(new Error('HTTP ' + res.status))))
          .then((text) => {
            // Lưu content vào Phụ đề Cache — lần sau play video này sẽ 0 request mạng
            const cache = readAssCache();
            const old = cache[subFile.name];
            if (!old || old.text !== text) {
              cache[subFile.name] = { text: text, addedAt: Date.now() };
              writeAssCache(cache);
              renderAssCacheList();
            }
            applyText(text);
            startSubtitleTicker();
          })
          .catch((e) => {
            console.warn('Lỗi tải .ass:', e);
            State.subtitles = [];
            applySubContextChanges(song);
          });
      }
    } else {
      applySubContextChanges(song);
    }
  }
  // Áp cài đặt phụ đề đã lưu riêng cho video / file .ass này (chỉ khi vẫn đang phát đúng bài đó)
  function applySubContextChanges(song) {
    if (!song) return;
    if (State.currentSong && State.currentSong.id !== song.id) return;
    activateSubContext();
    updateSubsToggleUI();
    if (State.subsEnabled) updateCurrentSubtitle();
  }
  // Cờ tránh khởi động gấp đôi RAF loop khi bật/tắt nút nhanh (race condition).
  let _subsTickerStarted = false;

  // Chuyen giay (float) sang chuoi "m:ss" hoac "h:mm:ss" (giong YouTube)
  function formatTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec2 = Math.floor(s % 60);
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(sec2).padStart(2, '0');
    return m + ':' + String(sec2).padStart(2, '0');
  }

  // Cap nhat thanh tien trinh video (filled %, handle, thoi gian hien tai / tong)
  function updateVideoProgress() {
    const curEl = $('#vpCurrent');
    const durEl = $('#vpDuration');
    const filled = $('#vpFilled');
    const handle = $('#vpHandle');
    if (!curEl || !durEl || !filled || !handle) return;

    const cur = ytGetCurrentTime();
    const dur = State.ytDuration || 0;
    curEl.textContent = formatTime(cur);
    durEl.textContent = dur > 0 ? formatTime(dur) : '0:00';

    const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
    filled.style.width = pct + '%';
    handle.style.left = pct + '%';
    const prg = $('#videoProgress');
    if (prg) prg.setAttribute('aria-valuenow', Math.round(pct));
  }

  function startSubtitleTicker() {
    // Nếu RAF loop đã được lên lịch (subsRAF khác null) hoặc đã khởi động, không làm gì thêm.
    if (State.subsRAF || _subsTickerStarted) return;
    _subsTickerStarted = true;
    (function loop() {
      if (!State.subsRAF) {
        // RAF đã bị hủy bên ngoài → dọn cờ cho lần khởi động sau.
        _subsTickerStarted = false;
        return;
      }
      try { updateCurrentSubtitle(); } catch (_e) {
        // Một cue bị lỗi render KHÔNG được phép làm ngắt toàn bộ luồng requestAnimationFrame,
        // nếu không phụ đề sẽ "đơ 1 frame" và chỉ hồi phục khi bật/tắt nút phụ đề.
      }
      try { updateVideoProgress(); } catch (_e) {}
      // Luôn lên lịch khung hình kế tiếp để phụ đề cập nhật liên tục khi video đang chạy.
      State.subsRAF = requestAnimationFrame(loop);
    })();
    // Dự phòng độc lập: nếu trình duyệt ngắt requestAnimationFrame (tab ẩn, nền, v.v.),
    // setInterval vẫn giữ phụ đề cập nhật liên tục. Không bị chặn bởi subsRAF.
    startSubtitleBackup();
  }
  function stopSubtitleTicker() {
    if (State.subsRAF) { cancelAnimationFrame(State.subsRAF); State.subsRAF = null; }
    _subsTickerStarted = false;
    if (State.subtitleBackupInterval) { clearInterval(State.subtitleBackupInterval); State.subtitleBackupInterval = null; }
    State._lastCueKey = '';
  }

  function startSubtitleBackup() {
    if (State.subtitleBackupInterval) return;
    State.subtitleBackupInterval = setInterval(() => {
      if (!State.subsEnabled) { stopSubtitleTicker(); return; }
      try { updateCurrentSubtitle(); } catch (_e) {}
    }, 150);
  }
  function updateCurrentSubtitle() {
    const overlay = $('#subtitleOverlay');
    if (!overlay || !State.ytPlayer) return;
    let current;
    try { current = ytGetCurrentTime(); } catch (_e) { return; }
    // Áp dụng timeshift (ms) + lưu chiều cao vùng hiển thị video để tính scaleH.
    // Đo từ .video-wrap (khung 16:9 thật) — giống extension đo layer khớp video
    // (engine-css.js: layerRect.height / playResY). Overlay span toàn khung nên
    // scaleH = kích thước khung video / PlayResY, đồng nhất fullscreen & non-fullscreen.
    const shiftSec = (State.timeShiftMs || 0) / 1000;
    const t = current + shiftSec;
    State.lastRenderTime = t;
    const videoFrame = overlay.closest('.video-wrap') || overlay.parentElement;
    const frameH = videoFrame
      ? (videoFrame.clientHeight || videoFrame.offsetHeight || overlay.clientHeight || 0)
      : 0;
    State.subOverlayHeight = frameH;
    State.subOverlayWidth = videoFrame
      ? (videoFrame.clientWidth || videoFrame.offsetWidth || overlay.clientWidth || 0)
      : 0;
    const active = State.subtitles.filter((s) => t >= s.start && t <= s.end);
    const cueKey = active.map(c => c.start + '|' + c.end + '|' + (c.text||'')).join(',');
    if (!State.subsEnabled || active.length === 0) {
      if (State._lastCueKey !== '') {
        State._lastCueKey = '';
        hideSubtitleOverlay();
      }
      return;
    }
    // Luon render lai DOM khi co active cues, khong bo qua neu cueKey trung
    // Đảm bảo phụ đề luôn hiển thị đúng thời điểm hiện tại, không bị đơ 1 frame.
    State._lastCueKey = cueKey;
    State.subsFrame = (State.subsFrame || 0) + 1;

    // Render từng cue ASS vào fragment trước, rồi gán vào overlay một lần.
    // Tránh xóa trắng overlay (innerHTML = '') khi có lỗi render 1 cue — đó là nguyên nhân
    // khiến phụ đề "đơ 1 frame" và chỉ cập nhật lại khi bật/tắt nút phụ đề.
    const fragAll = document.createDocumentFragment();
    let rendered = 0;
    try {
      active.forEach((cue) => {
        const frag = renderAssCue(cue);
        if (frag && frag.childNodes && frag.childNodes.length) {
          fragAll.appendChild(frag);
          rendered++;
        }
      });
    } catch (_e) {
      rendered = 0;
    }
    if (rendered === 0) { hideSubtitleOverlay(); return; }
    overlay.innerHTML = '';
    overlay.appendChild(fragAll);
    overlay.classList.add('show');
    // Tách chồng lấn: nếu nhiều cue hoạt động cùng lúc đè lên nhau, dịch dọc tách ra.
    try { resolveSubtitleCollisions(overlay); } catch (_e) {
      // Lỗi tách chồng lấn không được làm hỏng khung hiển thị phụ đề.
    }
  }

  // ── Tách chồng lấn giữa các phụ đề đang hiển thị ──
  // Hai cue coi là "đè" nhau khi khung ngoài của chúng trùng nhau theo cả chiều
  // ngang lẫn chiều dọc. Khi đó dịch cue phía dưới/trên tách ra theo hướng phù
  // hợp với kiểu neo (bottom → đẩy lên trên để giữ sát mép dưới; top → đẩy xuống;
  // giữa → đẩy nhau xa tâm). Lặp vài vòng cho tới khi hết đè hoặc hết lượt.
  function resolveSubtitleCollisions(overlay) {
    const cues = Array.from(overlay.querySelectorAll('.ass-cue'));
    if (cues.length < 2) return;
    const r = overlay.getBoundingClientRect();
    const ovH = r.height || 1;
    const GAP = Math.max(3, ovH * 0.012);         // khoảng trống tối thiểu giữa 2 dòng
    const readBox = (el) => {
      const b = el.getBoundingClientRect();
      return {
        el, v: el.dataset.v || 'bottom',
        top: b.top - r.top, bottom: b.bottom - r.top,
        left: b.left - r.left, right: b.right - r.left
      };
    };
    const apply = (bx, off) => {
      const el = bx.el;
      const cur = parseFloat(el.dataset.off || 0);
      if (cur === off) return;
      el.dataset.off = String(off);
      el.style.transform = 'translate(' + el.dataset.tx + ',' + el.dataset.ty + ') translateY(' + off + 'px)';
    };
    let boxes = cues.map(readBox);
    // Giới hạn vòng lặp để không treo; mỗi vòng chỉ cần 1 cặp đè đầu tiên được xử lý.
    for (let iter = 0; iter < 20; iter++) {
      let progressed = false;
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          // Trùng ngang: khung ngoài 2 cue chồng nhau theo trục X
          const hOverlap = a.left < b.right - 1 && a.right > b.left + 1;
          if (!hOverlap) continue;
          // Trùng dọc: chồng nhau theo trục Y (bỏ qua khoảng trống GAP)
          const vOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (vOverlap <= GAP) continue;
          // Xác định cue trên (top nhỏ hơn) và dưới
          const upper = a.top <= b.top ? a : b;
          const lower = upper === a ? b : a;
          const shift = vOverlap + GAP;
          if (a.v === 'top' || b.v === 'top') {
            // Neo trên → đẩy cue dưới xuống thêm (giữ cue trên sát mép trên)
            apply(lower, parseFloat(lower.el.dataset.off || 0) + shift);
          } else {
            // Neo dưới / giữa → đẩy cue trên lên (giữ cue dưới sát mép dưới)
            apply(upper, parseFloat(upper.el.dataset.off || 0) - shift);
          }
          // Cập nhật toạ độ sau khi dịch rồi tiếp tục vòng ngoài (đơn giản, ổn định)
          boxes = cues.map(readBox);
          progressed = true;
          break;
        }
        if (progressed) break;
      }
      if (!progressed) break;
    }
  }
  function hideSubtitleOverlay() {
    const overlay = $('#subtitleOverlay');
    if (overlay) {
      overlay.classList.remove('show');
      if (overlay.firstChild) overlay.innerHTML = '';
    }
  }

  function updateSubsToggleUI() {
    const label = $('#subsToggleLabel');
    const icon = $('#subsToggleIcon');
    const hasSubs = State.subtitles.length > 0;
    const btn = $('#subsToggle');
    if (btn) btn.disabled = !hasSubs;
    if (!hasSubs) {
      State.subsEnabled = false;
      if (label) label.textContent = 'Không có phụ đề';
      if (icon) icon.textContent = '🚫';
      hideSubtitleOverlay();
      return;
    }
    if (btn) btn.classList.toggle('active', State.subsEnabled);
    if (icon) icon.textContent = 'CC';
    if (label) label.textContent = State.subsEnabled ? 'Phụ đề: Bật' : 'Phụ đề: Tắt';
    if (State.subsEnabled) {
      startSubtitleTicker();
      updateCurrentSubtitle();
    } else {
      stopSubtitleTicker();
      hideSubtitleOverlay();
    }
  }

/* ──────────────────────────────────────────────────────
     7.6 CÀI ĐẶT PHỤ ĐỀ — POPUP MENU (port YouTube-Aegisub-Loader)
     ────────────────────────────────────────────────────── */
  const SUB_SETTINGS_KEY = 'kullanime_sub_settings_v1';
  const SUB_STORE_KEY = 'kullanime_sub_store_v2';     // lưu cài đặt theo từng video / file .ass
  const SUB_ACTIVE_TAB_KEY = 'kullanime_sub_active_tab_v1'; // nhớ tab lớn (Global/All/Style/Effect) đang chọn
  const SUB_SETTINGS_DEFAULTS = {
    fontSize: 90, outlineWidth: 3, blur: 6, color1: '#ffffff', color3: '#000000',
    spacing: 0, letterSpacing: 0.3, textZoom: 1.0, fontScale: 90, lineSpacing: 135,
    // fontScale: 90 -> ASS cỡ 100 hiển thị khoảng 90px trên web (gần với render MP4),
    // giúp chữ không to quá so với các trình phát video thường.
    useBox: false, deepGlow: false, boxColor: '#000000', boxOpacity: 0.5, boxBlur: 0, fontFamily: 'VNF-Comic Sans',
    fadIn: 200, fadOut: 200, popupOpacity: 0.95, popupZoom: 1.0,
    posX: 350, posY: 100, width: 820, height: 600,
    isBold: true, isItalic: false, isUnderline: false, isStrike: false,
    kPre:    { c1: '#ffffff', c3: '#000000', fs: 90, outl: 3, blur: 6, zoom: 1.0 },
    kActive: { c1: '#ffffff', c3: '#ff2d55', fs: 90, outl: 4, blur: 8, zoom: 1.1, zDur: 100 },
    kPost:   { c1: '#ffffff', c3: '#000000', fs: 90, outl: 3, blur: 6, zoom: 1.0 },
    autoWrap: true,         // tự xuống dòng khi chữ dài quá khung hình
    closeOnClickOutside: true,
    useGlobalStyles: false,
    useTextStroke: false,
    // ---- Hiệu ứng đặc biệt (port từ extension engine-css.js) ----
    specialEffect: 'none',
    effectSpeed: {},
    sineWaveAmplitude: 2
  };
  let _subPopupEl = null;
  let _subPopupDragging = false;
  let _subPopupDragOff = [0, 0];
  let _lastUsedSubSettings = null; // cài đặt của context gần nhất (để "kế thừa" sang video mới khi chưa có riêng)
  const _subFontOptions = ['VNF-Comic Sans', 'Arial', 'Tahoma', 'Verdana', 'Segoe UI', 'Times New Roman'];

  // --------------------- LƯU CÀI ĐẶT THEO TỪNG VIDEO / FILE .ASS ---------------------
  // Store: { [contextKey]: { subSettings, styleSettings, subsEnabled } } lưu ở localStorage.
  function readSubStore() {
    try {
      const raw = localStorage.getItem(SUB_STORE_KEY);
      if (!raw) return {};
      const st = JSON.parse(raw);
      return (st && typeof st === 'object') ? st : {};
    } catch (_e) { return {}; }
  }
  function writeSubStore(store) {
    try { localStorage.setItem(SUB_STORE_KEY, JSON.stringify(store)); } catch (_e) { /* quota */ }
  }
  // Chuỗi định danh cho video / file .ass đang phát
  function currentSubContext() {
    const s = State.currentSong;
    if (!s) return '__global__';
    if (s.ass_file) return 'ass:' + s.ass_file;
    if (s.youtube_id) return 'vid:' + s.youtube_id;
    return '__global__';
  }
  // Nạp cài đặt mặc định (cho lúc chưa phát bài nào)
  function loadSubSettings() {
    try {
      const raw = localStorage.getItem(SUB_SETTINGS_KEY); // nâng cấp từ v1 nếu có
      if (!raw) return JSON.parse(JSON.stringify(SUB_SETTINGS_DEFAULTS));
      return Object.assign({}, JSON.parse(JSON.stringify(SUB_SETTINGS_DEFAULTS)), JSON.parse(raw));
    } catch (_e) {
      return JSON.parse(JSON.stringify(SUB_SETTINGS_DEFAULTS));
    }
  }
  // Lưu cài đặt hiện tại (subSettings + per-style override) theo đúng context đang phát
  function saveSubSettings() {
    try {
      const store = readSubStore();
      store[currentSubContext()] = {
        subSettings: State.subSettings || {},
        styleSettings: State.styleSettings || {},
        subsEnabled: State.subsEnabled
      };
      writeSubStore(store);
      _lastUsedSubSettings = State.subSettings;
    } catch (_e) { /* ignore */ }
  }
  function ensureSubSettings() {
    if (!State.subSettings) State.subSettings = loadSubSettings();
    return State.subSettings;
  }
  // Được gọi trong playSong sau khi parse .ass: áp dụng cài đặt + per-style override đã lưu cho context này
  function activateSubContext() {
    const store = readSubStore();
    const ctx = currentSubContext();
    const entry = store[ctx];
    // Mỗi video ID / file .ass có config riêng trong cache. Nếu chưa từng lưu cho video
    // này → dùng MẶC ĐỊNH, KHÔNG kế thừa cài đặt của video trước (không đem qua video khác).
    State.subSettings = Object.assign({}, JSON.parse(JSON.stringify(SUB_SETTINGS_DEFAULTS)),
      (entry && entry.subSettings) || {});
    // Áp per-style override đã lưu lên styleSettings vừa parse
    if (entry && entry.styleSettings) {
      const saved = entry.styleSettings;
      for (const k of Object.keys(saved)) {
        const st = State.styleSettings && State.styleSettings[k];
        if (st) Object.assign(st, saved[k]);
      }
    }
    if (entry && typeof entry.subsEnabled === 'boolean') State.subsEnabled = entry.subsEnabled;
    _lastUsedSubSettings = State.subSettings;
  }
  function getSubFontOptionsHTML() {
    const gs = ensureSubSettings();
    const opts = _subFontOptions.map((f) =>
      '<option value="' + f + '"' + (gs.fontFamily === f ? ' selected' : '') + '>' + f + '</option>'
    ).join('');
    return '<select id="sub-fontSelect">' + opts + '<option value="custom">-- Load --</option></select>';
  }
  // Danh sách hiệu ứng CÓ hàm render trong app.js (import từ engine-css.js engine-css.js port).
  const _effectOptions = [
    { v: 'none', l: 'None (tắt)' },
    { v: 'rainbow_outline', l: '🌈 Rainbow Outline' },
    { v: 'rainbow_outline_rgb', l: '🌈 RGB Outline' },
    { v: 'rainbow_text', l: '🌈 RGB Text' },
    { v: 'sine_wave', l: '〰️ Sine Wave' },
    { v: 'shine_sweep', l: '✨ Shine / Sweep' },
    { v: 'split_color', l: '🔲 Split Color' },
    { v: 'retro_80s', l: '🌴 80s Retro' },
    { v: 'golden', l: '🏆 Golden Text' },
    { v: 'float_hover', l: '🎈 Float / Hover' },
    { v: 'breathe', l: '🌬️ Breathe' },
    { v: 'jello', l: '🍮 Jello' },
    { v: 'typewriter', l: '⌨️ Typewriter' },
    { v: 'pulse', l: '💓 Pulse / Heartbeat' },
    { v: 'shake', l: '🌊 Shake' },
    { v: 'glitch', l: '👾 Glitch' },
    { v: 'ghosting', l: '👻 Ghosting' },
    { v: 'water_reflection', l: '🪞 Water Reflection' },
    { v: 'd3d_block', l: '🧊 3D Block' },
    { v: 'glow_pulse', l: '💫 Glow Pulse' }
  ];
  function getEffectOptionsHTML(current) {
    return _effectOptions.map((o) =>
      '<option value="' + o.v + '"' + (current === o.v ? ' selected' : '') + '>' + o.l + '</option>'
    ).join('');
  }
  function getEffectSpeedDisplay(gs) {
    const eff = (gs && gs.specialEffect) || 'none';
    const sp = (gs && gs.effectSpeed) || {};
    const v = sp[eff];
    return (v != null && !isNaN(Number(v))) ? Number(v) : 1;
  }
  function renderSubGlobalRow(l, k, min, max, s) {
    const gs = ensureSubSettings();
    return '<div class="g-row"><label>' + l + '</label>' +
      '<input type="range" id="g-' + k + '" min="' + min + '" max="' + max + '" step="' + s + '" value="' + (gs[k] != null ? gs[k] : 0) + '">' +
      '<input type="number" id="g-' + k + 'Val" value="' + (gs[k] != null ? gs[k] : 0) + '" step="' + s + '" class="num-in"></div>';
  }
  function renderSubKTab(key) {
    const gs = ensureSubSettings();
    const obj = gs[key] || {};
    const isAct = key === 'kActive';
    const outl = (obj.outl != null ? obj.outl : (gs.outlineWidth != null ? gs.outlineWidth : 3));
    const blur = (obj.blur != null ? obj.blur : (gs.blur != null ? gs.blur : 6));
    const zoomPct = (obj.zoom != null ? Math.round(obj.zoom * 100) : (isAct ? 110 : 100));
    return '' +
      '<div class="g-row"><label style="white-space:nowrap;">Viền</label>' +
        '<input type="range" data-k="' + key + '" data-type="outl" min="0" max="30" step="0.1" value="' + outl + '">' +
        '<input type="number" data-k="' + key + '" data-type="outl" value="' + outl + '" class="num-in" step="0.1">' +
      '</div>' +
      '<div class="g-row"><label style="white-space:nowrap;">Blur</label>' +
        '<input type="range" data-k="' + key + '" data-type="blur" min="0" max="100" step="0.1" value="' + blur + '">' +
        '<input type="number" data-k="' + key + '" data-type="blur" value="' + blur + '" class="num-in" step="0.1">' +
      '</div>' +
      '<div class="g-row k-colorzoom-row">' +
        '<span class="k-col"><i>1c</i><input type="color" data-k="' + key + '" data-type="c1" value="' + (obj.c1 || '#ffffff') + '"></span>' +
        '<span class="k-col"><i>3c</i><input type="color" data-k="' + key + '" data-type="c3" value="' + (obj.c3 || '#000000') + '"></span>' +
        '<label class="k-zoom-lab" style="white-space:nowrap;">Zoom</label>' +
        numStepperHTML('<input type="number" data-k="' + key + '" data-type="zoom" value="' + zoomPct + '" class="num-in" step="5" min="20" max="300">', 5) + '<span class="sub-pct">%</span>' +
        (isAct ? '<span class="sub-foot-sep"></span>' +
          '<span class="k-inout-lab" style="white-space:nowrap;">In/Out</span>' +
          numStepperHTML('<input type="number" data-k="' + key + '" data-type="zDur" value="' + (obj.zDur != null ? obj.zDur : 100) + '" class="num-in" step="10" min="0">', 10) +
          '<span class="sub-pct">ms</span>' : '') +
      '</div>';
  }
  const PLAYER_PREFS_KEY = 'kullanime_player_prefs_v1';
  function loadPlayerPrefs() {
    try {
      const raw = localStorage.getItem(PLAYER_PREFS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (typeof p.autoNext === 'boolean') State.autoNext = p.autoNext;
      if (typeof p.shuffle === 'boolean') State.shuffle = p.shuffle;
      if (typeof p.repeat === 'boolean') State.repeat = p.repeat;
      if (typeof p.ytControlsEnabled === 'boolean') State.ytControlsEnabled = p.ytControlsEnabled;
    } catch (_e) { /* ignore */ }
  }
  function savePlayerPrefs() {
    try { localStorage.setItem(PLAYER_PREFS_KEY, JSON.stringify({ autoNext: State.autoNext, shuffle: State.shuffle, repeat: State.repeat, ytControlsEnabled: State.ytControlsEnabled })); } catch (_e) { /* ignore */ }
  }

  // ===================== HIỆU ỨNG NỀN (đêm sao + hoa anh đào) =====================
  // Sao: rải ~60 span .star-dot vào #bgAurora — CHUNG LỚP với cánh hoa sakura
  // (các span .petal). DOM thật, không box-shadow, không ::before → hiện chắc chắn
  // giống hệt sakura trên mọi môi trường deploy. Công tắc #bgFxToggle: icon ✨ duy nhất.
  const BGFX_KEY = 'kullanime_bgfx';
  function buildStarField() {
    const layer = $('#bgAurora');
    if (!layer || layer.dataset.starsBuilt) return;
    layer.dataset.starsBuilt = '1';
    const n = 60;
    let seed = 20260912;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      s.className = 'star-dot';
      const size = (1 + rnd() * 2.4).toFixed(1);   // 1–3.4px: chấm sao thanh mảnh
      const glow = (2 + rnd() * 3).toFixed(1);
      s.style.cssText = 'top:' + (rnd() * 100).toFixed(1) + '%;left:' + (rnd() * 100).toFixed(1) + '%;'
        + 'width:' + size + 'px;height:' + size + 'px;'
        + 'opacity:' + (0.35 + rnd() * 0.6).toFixed(2) + ';'
        + 'box-shadow:0 0 ' + glow + 'px rgba(255,255,255,0.95);'
        + 'animation-delay:-' + (rnd() * 3).toFixed(2) + 's;animation-duration:' + (2 + rnd() * 3).toFixed(1) + 's;';
      frag.appendChild(s);
    }
    layer.appendChild(frag);
  }
  function applyBgFx(mode) {
    document.body.classList.remove('fx-mode-off', 'fx-mode-stars', 'fx-mode-fireworks');
    document.body.classList.add('fx-mode-' + mode);
    const btn = $('#bgFxToggle');
    if (btn) {
      if (mode === 'off') {
        btn.textContent = '✨';
        btn.setAttribute('aria-label', 'Bật hiệu ứng sao + sakura');
        btn.setAttribute('aria-pressed', 'false');
        btn.style.opacity = '0.5';
      } else if (mode === 'stars') {
        btn.textContent = '✨';
        btn.setAttribute('aria-label', 'Bật hiệu ứng pháo hoa');
        btn.setAttribute('aria-pressed', 'true');
        btn.style.opacity = '1';
      } else {
        btn.textContent = '🎆';
        btn.setAttribute('aria-label', 'Tắt hiệu ứng');
        btn.setAttribute('aria-pressed', 'true');
        btn.style.opacity = '1';
      }
    }
    if (mode === 'fireworks') { startFireworks(); } else { stopFireworks(); }
  }
  function loadBgFx() {
    let mode = 'stars';
    try {
      const raw = localStorage.getItem(BGFX_KEY);
      if (raw === 'off') mode = 'off';
      else if (raw === 'fireworks') mode = 'fireworks';
    } catch (_e) { /* ignore */ }
    buildStarField();
    applyBgFx(mode);
    const btn = $('#bgFxToggle');
    if (btn && !btn.dataset.bound) {
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        const cur = document.body.classList.contains('fx-mode-off') ? 'off'
          : document.body.classList.contains('fx-mode-fireworks') ? 'fireworks' : 'stars';
        const next = cur === 'off' ? 'stars' : cur === 'stars' ? 'fireworks' : 'off';
        try { localStorage.setItem(BGFX_KEY, next); } catch (_e) { /* ignore */ }
        applyBgFx(next);
      });
    }
    if (!document.body.dataset.bgPauseBound) {
      document.body.dataset.bgPauseBound = '1';
      document.addEventListener('visibilitychange', () => {
        document.body.classList.toggle('bg-paused', !!document.hidden);
        if (document.hidden) { stopFireworks(); } else if (document.body.classList.contains('fx-mode-fireworks')) { startFireworks(); }
      });
    }
  }

  // ===================== PHÁO HOA CANVAS =====================
  // Hệ số thời gian 0.7 = hiệu ứng chậm hơn 30% (vận tốc ×0.7, gia tốc ×0.7² →
  // vẫn nổ đúng độ cao/hình dạng cũ nhưng đi chậm hơn, decay ×0.7 → tàn chậm hơn)
  const FW_SLOW = 0.7;
  const _fw = {
    canvas: null, ctx: null, raf: 0, rockets: [], particles: [],
    running: false, w: 0, h: 0, nextLaunch: 0
  };
  function initFireworksCanvas() {
    _fw.canvas = $('#fireworksCanvas');
    if (!_fw.canvas) return;
    _fw.ctx = _fw.canvas.getContext('2d');
    const resize = () => {
      _fw.w = _fw.canvas.width = window.innerWidth;
      _fw.h = _fw.canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);
  }
  // ---- Sinh điểm outline cho từng hình nổ (toạ độ đơn vị, bán kính ≤ 1) ----
  function fwCirclePts(cx, cy, r, n) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    return pts;
  }
  function fwEllipsePts(cx, cy, rx, ry, rot, n) {
    const c = Math.cos(rot), s = Math.sin(rot), pts = [];
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n;
      const ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      pts.push({ x: cx + ex * c - ey * s, y: cy + ex * s + ey * c });
    }
    return pts;
  }
  function fwEllipseHit(cx, cy, rx, ry, rot) {
    const c = Math.cos(rot), s = Math.sin(rot);
    return (x, y) => {
      const dx = x - cx, dy = y - cy;
      const lx = dx * c + dy * s, ly = -dx * s + dy * c;
      return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) < 1;
    };
  }
  // Đều theo cung trên đường gấp khúc đóng → giữ nguyên góc nhọn (tai mèo, cánh sao)
  function fwPolyPts(verts, n) {
    const segs = []; let total = 0;
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i], b = verts[(i + 1) % verts.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      segs.push({ a, b, len }); total += len;
    }
    const pts = [];
    for (let i = 0; i < n; i++) {
      let d = (total * i) / n;
      for (const sg of segs) {
        if (d <= sg.len) {
          const t = sg.len ? d / sg.len : 0;
          pts.push({ x: sg.a.x + (sg.b.x - sg.a.x) * t, y: sg.a.y + (sg.b.y - sg.a.y) * t });
          break;
        }
        d -= sg.len;
      }
    }
    return pts;
  }
  function fwPolyHit(verts) {
    return (x, y) => {
      let inside = false;
      for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
        const xi = verts[i].x, yi = verts[i].y, xj = verts[j].x, yj = verts[j].y;
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
  }
  // Viền hợp nhất nhiều thành phần: bỏ điểm nằm TRONG thành phần khác
  // → tai mèo/thỏ không lộ dots vào trong đầu, chỉ hiện silhouette ngoài cùng
  function fwUnion(components) {
    let out = [];
    components.forEach((c, i) => {
      const others = components.filter((_, j) => j !== i);
      out = out.concat(c.pts.filter((p) => !others.some((o) => o.hit(p.x, p.y))));
    });
    return out;
  }
  // Cửa sổ chọn hình — trộn đều để màn hình luôn có tròn, vành, sao, mèo, thỏ
  function fwPickShape() {
    const r = Math.random();
    if (r < 0.36) return 'circle';  // tròn đầy đặn 2 lớp (nền)
    if (r < 0.50) return 'ring';    // vành mảnh sắc nét
    if (r < 0.70) return 'star5';   // ngôi sao 5 cánh
    if (r < 0.85) return 'cat';     // mèo — tai nhọn
    return 'rabbit';                // thỏ — tai dài tròn
  }
  function fwShapePts(kind, n) {
    if (kind === 'circle') {
      // Vành đều + 30% lớp trong so le đều → nổ đầy, giữa không rỗng, vẫn tròn
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n;
        const s = i % 10 < 3 ? 0.52 : 1;
        pts.push({ x: Math.cos(a) * s, y: Math.sin(a) * s });
      }
      return pts;
    }
    if (kind === 'ring') return fwCirclePts(0, 0, 1, n);
    if (kind === 'star5') {
      const verts = [];
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (Math.PI * k) / 5; // cánh đỉnh hướng lên
        const rad = k % 2 === 0 ? 1 : 0.45;
        verts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
      }
      return fwPolyPts(verts, n);
    }
    if (kind === 'rabbit') {
      const head = {
        pts: fwCirclePts(0, 0.20, 0.60, Math.round(n * 0.66)),
        hit: (x, y) => Math.hypot(x, y - 0.20) < 0.60
      };
      const mkEar = (sign) => {
        const cx = 0.30 * sign, cy = -0.62, rot = 0.16 * sign;
        return {
          pts: fwEllipsePts(cx, cy, 0.13, 0.30, rot, Math.round(n * 0.30)),
          hit: fwEllipseHit(cx, cy, 0.13, 0.30, rot)
        };
      };
      return fwUnion([head, mkEar(-1), mkEar(1)]);
    }
    if (kind === 'cat') {
      const head = {
        pts: fwCirclePts(0, 0.22, 0.62, Math.round(n * 0.68)),
        hit: (x, y) => Math.hypot(x, y - 0.22) < 0.62
      };
      const mkEar = (sign) => {
        const verts = [
          { x: 0.54 * sign, y: -0.09 }, // chân tai 1 (trên vòng đầu)
          { x: 0.60 * sign, y: -0.80 }, // chóp tai nhọn
          { x: 0.16 * sign, y: -0.38 }  // chân tai 2
        ];
        return { pts: fwPolyPts(verts, Math.round(n * 0.30)), hit: fwPolyHit(verts) };
      };
      return fwUnion([head, mkEar(-1), mkEar(1)]);
    }
    return fwCirclePts(0, 0, 1, n);
  }
  function spawnRocket() {
    const x = _fw.w * (0.10 + Math.random() * 0.80);
    const g = 0.045 * FW_SLOW * FW_SLOW; // đúng gia tốc rocket đang dùng trong fwLoop
    // ~40% rocket nổ ở GIỮA màn hình (dải 36–60% chiều cao): tính vy₀ để đúng đỉnh bay
    // = targetY (vận tốc cũ không đủ với gravity → chỉ nổ được quanh đáy như trước).
    // Còn lại giữ nguyên kiểu nổ thấp như cũ.
    let targetY = _fw.h * (0.1 + Math.random() * 0.35);
    let vy = -(3 + Math.random() * 1.5) * FW_SLOW;
    if (Math.random() < 0.4) {
      targetY = _fw.h * (0.36 + Math.random() * 0.24);
      vy = -Math.sqrt(2 * g * (_fw.h - targetY));
    }
    const hue = Math.floor(Math.random() * 360);
    _fw.rockets.push({
      x, y: _fw.h, targetY, vx: (Math.random() - 0.5) * 0.32, vy, hue, trail: []
    });
  }
  function explode(x, y, hue) {
    const shape = fwPickShape();
    const n = 90 + Math.floor(Math.random() * 24);
    const pts = fwShapePts(shape, n);
    // CÙNG maxSpeed cho mọi hạt (jitter ±3%) → vành nổ SẠCH, ĐỀU, không lởm chởm
    const maxSpeed = (2.7 + Math.random() * 0.8) * FW_SLOW;
    for (const p of pts) {
      const spd = maxSpeed * (0.97 + Math.random() * 0.06);
      const hj = ((hue + Math.random() * 24 - 12) + 360) % 360; // màu quanh hue rocket ±12°
      const clr = 'hsl(' + hj + ',100%,' + (62 + Math.random() * 14) + '%)';
      _fw.particles.push({
        x, y, vx: p.x * spd, vy: p.y * spd,
        life: 1,
        decay: (0.003 + Math.random() * 0.0045) * FW_SLOW,          // tàn chậm hơn 30%
        gravity: (0.015 + Math.random() * 0.01125) * FW_SLOW * FW_SLOW,
        size: 1.5 + Math.random() * 1.9, clr, alpha: 1
      });
    }
  }
  function fwLoop(ts) {
    if (!_fw.running) return;
    const ctx = _fw.ctx;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.13)'; // mờ dần chậm hơn 30% (0.18×0.7)
    ctx.fillRect(0, 0, _fw.w, _fw.h);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = _fw.rockets.length - 1; i >= 0; i--) {
      const r = _fw.rockets[i];
      r.trail.push({ x: r.x, y: r.y, life: 1 });
      if (r.trail.length > 11) r.trail.shift(); // đường lên dài hơn do bay chậm
      r.x += r.vx; r.y += r.vy; r.vy += 0.045 * FW_SLOW * FW_SLOW;
      for (const t of r.trail) {
        ctx.beginPath();
        ctx.arc(t.x, t.y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = 'hsla(' + r.hue + ',100%,70%,' + (t.life * 0.6) + ')';
        ctx.fill();
        t.life -= 0.084; // 0.12×0.7
      }
      if (r.vy >= -1 * FW_SLOW || r.y <= r.targetY) {
        explode(r.x, r.y, r.hue);
        _fw.rockets.splice(i, 1);
      }
    }
    for (let i = _fw.particles.length - 1; i >= 0; i--) {
      const p = _fw.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += p.gravity; p.vx *= 0.993; // drag theo hệ số chậm
      p.life -= p.decay; p.alpha = Math.max(0, p.life);
      if (p.life <= 0) { _fw.particles.splice(i, 1); continue; }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.alpha, 0, Math.PI * 2);
      ctx.fillStyle = p.clr;
      ctx.globalAlpha = p.alpha;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Nhịp bắn theo LỊCH cố định — không random mỗi frame → pháo không bị dồn/hở đều
    if (ts >= _fw.nextLaunch) {
      spawnRocket();
      _fw.nextLaunch = ts + 2300 + Math.random() * 3050; // (1600+rand*2134)/0.7 → chậm 30%
    }
    _fw.raf = requestAnimationFrame(fwLoop);
  }
  function startFireworks() {
    if (_fw.running) return;
    if (!_fw.ctx) initFireworksCanvas();
    _fw.running = true;
    _fw.nextLaunch = 0;
    _fw.raf = requestAnimationFrame(fwLoop);
  }
  function stopFireworks() {
    _fw.running = false;
    if (_fw.raf) cancelAnimationFrame(_fw.raf);
    _fw.raf = 0;
    if (_fw.ctx) _fw.ctx.clearRect(0, 0, _fw.w, _fw.h);
    _fw.rockets = [];
    _fw.particles = [];
  }

  // ===================== PANEL SUB SETTINGS (giống chat) =====================
  // Panel cố định (#subPanel) trong index.html, mở kiểu chat: header + nút ✕ đóng,
  // đóng bằng Esc / bấm ngoài / nút ✕. Nội dung 2 khối dọc cuộn liên tục:
  // "Cài đặt chung" + "Cài đặt từng style".
  // Giữ nguyên mọi ID/class mà setupSubPopupEvents + renderSubStyleItems dựa vào.
  function isSubPanelOpen() {
    return !!(_subPopupEl && !_subPopupEl.classList.contains('hidden') && !_subPopupEl.classList.contains('is-closing'));
  }
  // Luu nut cuoi cung duoc nhan de xac dinh vi tri hien menu (duoi nut trong khung player hoac duoi khung video)
  let _lastSubBtn = null;
  // Luu nut da mo menu de cap nhat vi tri khi fullscreenchange
  let _lastOpenBtn = null;

  // Cap nhat vi tri cua menu cai dat phu de (goi tu showSubPanel va fullscreenchange)
  function updateSubPanelPosition() {
    if (!_subPopupEl || _subPopupEl.classList.contains('hidden') || _subPopupEl.classList.contains('is-closing')) return;

    const btn = _lastOpenBtn || _lastSubBtn;
    _subPopupEl.style.position = 'fixed';
    _subPopupEl.style.zIndex = '2147483647';

    // Nut cai dat phu de trong khung video (videoSubSettingsBtn2): hien ngay duoi nut bam,
    // khong o giua man hinh, rong tu dong du de hien het thong so.
    if (btn && btn.id === 'videoSubSettingsBtn2') {
      const btnRect = btn.getBoundingClientRect();
      _subPopupEl.style.top = (window.scrollY + btnRect.bottom + 4) + 'px';
      _subPopupEl.style.left = (window.scrollX + btnRect.left) + 'px';
      _subPopupEl.style.width = 'auto';
      _subPopupEl.style.maxWidth = 'min(600px, calc(100vw - 24px))';
      return;
    }

    // Nut cai dat phu de trong thanh dieu khien video (videoSubSettingsBtn): popup do xuong
    // tu phia duoi thanh tien trinh, rong bang chieu rong cot video player.
    if (btn && btn.id === 'videoSubSettingsBtn') {
      const btnRect = btn.getBoundingClientRect();
      const playerCol = $('.player-column');
      const pRect = playerCol ? playerCol.getBoundingClientRect() : null;
      _subPopupEl.style.top = (window.scrollY + btnRect.bottom + 4) + 'px';
      _subPopupEl.style.left = (window.scrollX + (pRect ? pRect.left : btnRect.left)) + 'px';
      if (pRect) {
        _subPopupEl.style.setProperty('width', pRect.width + 'px', 'important');
        _subPopupEl.style.setProperty('max-width', 'none', 'important');
      } else {
        _subPopupEl.style.width = 'auto';
        _subPopupEl.style.maxWidth = '506px';
      }
      return;
    }

    // Mac dinh: duoi khung video player, rong dung cot player
    const videoWrap = $('.video-wrap');
    const playerCol = $('.player-column');
    const vRect = videoWrap ? videoWrap.getBoundingClientRect() : null;
    const pRect = playerCol ? playerCol.getBoundingClientRect() : null;
    if (vRect && pRect) {
      _subPopupEl.style.top = (window.scrollY + vRect.bottom) + 'px';
      _subPopupEl.style.left = (window.scrollX + pRect.left) + 'px';
      _subPopupEl.style.width = pRect.width + 'px';
      _subPopupEl.style.maxWidth = '506px';
    } else {
      _subPopupEl.style.top = '';
      _subPopupEl.style.left = '';
      _subPopupEl.style.width = '';
      _subPopupEl.style.maxWidth = '';
    }
  }

  function showSubPanel() {
    if (_subPopupEl) _subPopupEl.classList.remove('hidden', 'is-closing');
    ['#videoSubSettingsBtn', '#videoSubSettingsBtn2'].forEach(sel => {
      const fab = $(sel);
      if (fab) { fab.setAttribute('aria-expanded', 'true'); fab.classList.add('active'); }
    });
    _lastOpenBtn = _lastSubBtn;
    // Khi đang fullscreen: di chuyển panel vào trong .video-wrap để nằm cùng top layer với video,
    // tránh bị che bởi phần tử fullscreen (Fullscreen API chỉ render top layer của phần tử đang fullscreen).
    if ((document.fullscreenElement || document.webkitFullscreenElement) && _subPopupEl) {
      const wrap = $('.video-wrap');
      if (wrap && !wrap.contains(_subPopupEl)) wrap.appendChild(_subPopupEl);
    }
    updateSubPanelPosition();
    requestAnimationFrame(() => {
      if (!_subPopupEl) return;
      const bar = _subPopupEl.querySelector('.sub-mtabs');
      const active = _subPopupEl.querySelector('.sub-mtab.active');
      if (bar && active) moveTabIndicator(bar, active);
      autoSizeAllNumInputs(_subPopupEl);
    });
  }
  function hideSubPanel() {
    if (_subPopupEl) _subPopupEl.classList.add('is-closing');
    setTimeout(() => {
      if (_subPopupEl) _subPopupEl.classList.add('hidden');
      // Đưa panel về vị trí gốc trong .player-column khi không còn fullscreen
      if (_subPopupEl && !(document.fullscreenElement || document.webkitFullscreenElement)) {
        const playerCol = $('.player-column');
        if (playerCol && !playerCol.contains(_subPopupEl)) playerCol.appendChild(_subPopupEl);
      }
    }, 160);
    ['#videoSubSettingsBtn', '#videoSubSettingsBtn2'].forEach(sel => {
      const fab = $(sel);
      if (fab) { fab.setAttribute('aria-expanded', 'false'); fab.classList.remove('active'); }
    });
  }
  function createSubPopup() {
    if (_subPopupEl && document.body.contains(_subPopupEl) && ($('#subPanelBody') && $('#subPanelBody').children.length)) return _subPopupEl;
    const gs = ensureSubSettings();
    const panel = _subPopupEl || $('#subPanel');
    if (!panel) return null;
    const ctxLabel = (State.currentSong && (State.currentSong.ass_file || State.currentSong.title)) || 'Mặc định';
    panel.innerHTML = '';
    const header = document.createElement('div');
    header.className = 'sub-panel-header';
    header.innerHTML =
      // 1 hàng: [🗑️ ALL reset] [tên file chạy marquee] [🔄 Reset video này] [✕]
      '<button type="button" class="sub-reset-all-btn" id="subResetAll" title="Xoá TOÀN BỘ config + cache của TẤT CẢ video">🗑️ ALL</button>' +
      '<em class="sub-panel-ctx" id="subPanelCtx" title="' + esc(ctxLabel) + '"><span class="sub-ctx-scroll"><span class="sub-ctx-text">' + esc(ctxLabel) + '</span><span class="sub-ctx-text">' + esc(ctxLabel) + '</span></span></em>' +
      '<div class="sub-header-actions">' +
        '<button type="button" class="sub-reset-ctx" id="subResetCtx" title="Reset tất cả cài đặt + cache của video này (xóa mọi cấu hình đã chọn)">🔄 Reset</button>' +
        '<button type="button" class="sub-panel-close" id="subPanelClose" aria-label="Đóng cài đặt phụ đề" title="Đóng (Esc)">✕</button>' +
      '</div>';
    const body = document.createElement('div');
    body.className = 'sub-panel-body';
    body.id = 'subPanelBody';
    body.innerHTML = buildSubPopupHTML(gs);
    panel.appendChild(header);
    panel.appendChild(body);
    _subPopupEl = panel;
    setupSubPopupEvents();
    autoSizeAllNumInputs(panel);
    return panel;
  }
  function toggleSubPopup() {
    createSubPopup();
    if (!_subPopupEl) return;
    if (isSubPanelOpen()) { hideSubPanel(); }
    else {
      showSubPanel();
      renderSubStyleItems();
      if (State.subsEnabled) updateCurrentSubtitle();
    }
  }

  // Re-render nội dung khối body của panel ngay tại chỗ (không gỡ aside khỏi DOM),
  // dùng khi reset / restore để làm mới toàn bộ giá trị cài đặt.
  function rerenderSubPanel() {
    const panel = _subPopupEl || $('#subPanel');
    if (!panel) return;
    const body = $('#subPanelBody');
    if (body) body.innerHTML = buildSubPopupHTML(ensureSubSettings());
    _subPopupEl = panel;
    setupSubPopupEvents();
    autoSizeAllNumInputs(panel);
  }

  // Tạo HTML nội dung panel body: thanh công cụ CHUNG (Font + B/I/U/S + %scale + reset)
  // luôn hiển thị trên hàng chọn Cài đặt chung / Cài đặt từng style, và hoạt động kể cả
  // khi đang ở Cài đặt từng style. Thanh Timeshift nằm ở header (createSubPopup).
  function buildSubPopupHTML(gs) {
    const useCommon = !!(gs.useGlobalStyles);
    // Tab All/Style được quyết định bởi useGlobalStyles (đã persist theo từng video),
    // nên CHỈ nhớ lại 2 tab "độc lập" là Global / Effect; 2 tab mode (All/Style) luôn
    // fallback theo mode đang dùng để tránh lệch với nút mode-on.
    if (!State._subActiveTab || State._subActiveTab === 'common' || State._subActiveTab === 'styles') {
      let saved = null;
      try { saved = localStorage.getItem(SUB_ACTIVE_TAB_KEY); } catch (_e) { saved = null; }
      State._subActiveTab = (saved === 'all' || saved === 'effect') ? saved : null;
    }
    const activeM = State._subActiveTab || (useCommon ? 'common' : 'styles');
    return '' +
      // ---------- Thanh công cụ CHUNG 1 dòng: Font + B/I/U/S + Cỡ chữ % + reset ----------
      '<div class="sub-global-toolbar">' +
        '<span class="sub-gtb-lab">Aa</span>' + getSubFontOptionsHTML() +
        '<div class="sub-gtb-fmt">' +
          '<button type="button" class="format-btn ' + (gs.isBold ? 'active' : '') + '" id="sub-btn-isBold" title="In đậm">B</button>' +
          '<button type="button" class="format-btn ' + (gs.isItalic ? 'active' : '') + '" id="sub-btn-isItalic" title="In nghiêng">I</button>' +
          '<button type="button" class="format-btn ' + (gs.isUnderline ? 'active' : '') + '" id="sub-btn-isUnderline" title="Gạch chân">U</button>' +
          '<button type="button" class="format-btn ' + (gs.isStrike ? 'active' : '') + '" id="sub-btn-isStrike" title="Gạch ngang">S</button>' +
        '</div>' +
        '<span class="sub-gtb-sep"></span>' +
        '<label class="sub-gtb-lab sub-gtb-lab-sm">A%</label>' +
        '<input type="range" id="g-fontScale" min="50" max="200" step="1" value="' + (gs.fontScale != null ? gs.fontScale : 100) + '">' +
        '<input type="number" id="g-fontScaleVal" value="' + (gs.fontScale != null ? gs.fontScale : 100) + '" step="1" min="50" max="200" class="num-in">' +
        '<button type="button" class="sub-gtb-reset" id="sub-gtb-reset" title="Về mặc định: cỡ 100%, bỏ chọn B/I/U/S, font mặc định">⟳</button>' +
      '</div>' +

      // ---------- 4 tab lớn: Global / All / Style / Effect ----------
      '<div class="sub-mtabs" role="tablist">' +
        '<span class="sub-mtab-ind" aria-hidden="true"></span>' +
        '<button type="button" class="sub-mtab' + (activeM === 'all' ? ' active' : '') + '" data-m="all" role="tab">🗂 Global</button>' +
        '<button type="button" class="sub-mtab' + (activeM === 'common' ? ' active' : '') + (useCommon ? ' mode-on' : '') + '" data-m="common" role="tab">🌍 All</button>' +
        '<button type="button" class="sub-mtab' + (activeM === 'styles' ? ' active' : '') + (!useCommon ? ' mode-on' : '') + '" data-m="styles" role="tab">🎨 Style</button>' +
        '<button type="button" class="sub-mtab' + (activeM === 'effect' ? ' active' : '') + '" data-m="effect" role="tab">✨ Effect</button>' +
      '</div>' +

      // ---------- Panel 0: Global (Fade + Box + LetterSpacing + Timeshift + Reset + Actions) ----------
      '<div class="sub-mtab-panel" data-m="all" role="tabpanel" style="display:' + (activeM === 'all' ? 'block' : 'none') + ';">' +
        '<div class="sub-panel-footer">' +
          // ---- Hàng 1: Fade In/Out (sát trái) + Timeshift (sát phải) ----
          '<div class="sub-foot-row sub-ts-row sub-ft-fade-ts">' +
            '<div class="sub-fade-group">' +
              '<label class="sub-fade-lab">Fade In:</label>' +
              numStepperHTML('<input type="number" id="g-fadIn" value="' + (gs.fadIn || 200) + '" class="num-in sub-fade-in" min="0" max="2000" step="10">', 10) +
              '<label class="sub-fade-out-lab">Out:</label>' +
              numStepperHTML('<input type="number" id="g-fadOut" value="' + (gs.fadOut || 200) + '" class="num-in sub-fade-out" min="0" max="2000" step="10">', 10) +
            '</div>' +
            '<div class="sub-ts-bar">' +
              '<span class="sub-ts-ico" title="Timeshift">⏱</span>' +
              '<button type="button" id="sub-ts-dec" title="Lùi 100ms">−</button>' +
              '<input type="text" id="sub-ts-input" value="' + (State.timeShiftMs || 0) + '" inputmode="numeric" aria-label="Timeshift (ms)">' +
              '<span class="sub-ts-ms">ms</span>' +
              '<button type="button" id="sub-ts-inc" title="Tiến 100ms">+</button>' +
              '<button type="button" id="sub-ts-zero" title="Đặt lại về 0">⟳</button>' +
              '<button type="button" id="sub-ts-dl" title="Tải file .ass đã shift time" style="color:#5eead4">💾</button>' +
            '</div>' +
          '</div>' +
          // ---- Hàng 2: Hộp nền ----
          '<div class="sub-foot-row">' +
            '<label class="sub-box-lab"><input type="checkbox" id="g-useBox" ' + (gs.useBox ? 'checked' : '') + '> Hộp nền</label>' +
            '<input type="color" id="g-boxColor" value="' + (gs.boxColor || '#000000') + '">' +
            '<input type="range" id="g-boxBlur" min="0" max="50" step="1" value="' + (gs.boxBlur != null ? gs.boxBlur : 0) + '" class="sub-box-blur">' +
          '</div>' +
          // ---- Hàng 3: Khoảng cách chữ ----
          '<div class="sub-foot-row">' +
            '<label class="sub-lsp-lab">Khoảng cách chữ</label>' +
            '<input type="range" id="g-letterSpacing" min="-5" max="20" step="0.1" value="' + (gs.letterSpacing != null ? gs.letterSpacing : 0.3) + '" class="sub-letter-spacing">' +
            '<input type="number" id="g-letterSpacingVal" min="-5" max="20" step="0.1" value="' + (gs.letterSpacing != null ? gs.letterSpacing : 0.3) + '" class="num-in sub-lsp-val">' +
            '<button type="button" id="sub-lsp-reset" class="sub-lsp-reset" title="Reset khoảng cách chữ về mặc định (0.3)">⟳</button>' +
          '</div>' +
          // ---- Hàng 3.5: Tự xuống dòng khi chữ quá dài ---- 
          '<div class="sub-foot-row">' +
            '<label class="sub-box-lab"><input type="checkbox" id="g-autoWrap" ' + (gs.autoWrap !== false ? 'checked' : '') + '> Tự xuống dòng khi chữ dài</label>' +
          '</div>' +
          // ---- Hàng 4: Reset Global + Actions ----
          '<div class="sub-foot-row sub-ts-row">' +
            '<button type="button" id="sub-settings-reset" class="sub-reset-global-btn" title="Reset cài đặt chung (Global) về mặc định">↺ Reset Global</button>' +
            '<span class="sub-foot-sep"></span>' +
            '<div class="sub-foot-actions">' +
              '<label class="sub-foot-lab"><input type="checkbox" id="sub-close-outside" ' + (gs.closeOnClickOutside ? 'checked' : '') + '> Đóng khi click ngoài</label>' +
              '<button type="button" id="subYtControlsToggle" class="pc-toggle" title="Bật/tắt điều khiển YouTube" aria-label="Bật/tắt điều khiển YouTube">' + (State.ytControlsEnabled ? 'YT 🔊' : 'YT 🔇') + '</button>' +
              '<button type="button" id="sub-backup" title="Backup settings + cache">💾</button>' +
              '<button type="button" id="sub-restore" title="Restore từ file JSON">📥</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // ---------- Panel 1: All (chỉ 3 tab karaoke: Pre / Active / Post) ----------
      '<div class="sub-mtab-panel" data-m="common" role="tabpanel" style="display:' + (activeM === 'common' ? 'block' : 'none') + ';">' +

        // ---- Cỡ chữ CHUNG: dùng cho cả 3 trạng thái karaoke + style không karaoke ----
        // Nằm dưới hàng chọn "Cài đặt chung / Cài đặt từng style" và trên 3 tab karaoke (Pre/Active/Post).
        '<div class="g-row k-fs-row"><label style="white-space:nowrap;">Cỡ chữ</label>' +
          '<input type="range" data-k="fs" data-type="fs" min="20" max="300" step="1" value="' + (gs.fontSize != null ? gs.fontSize : 70) + '">' +
          '<input type="number" data-k="fs" data-type="fs" value="' + (gs.fontSize != null ? gs.fontSize : 70) + '" class="num-in" step="1">' +
        '</div>' +

        '<div class="pill-tabs">' +
          '<span class="pill-ind" aria-hidden="true"></span>' +
          '<div class="pill-tab active" data-pill="settings">🥽 Pre</div>' +
          '<div class="pill-tab" data-pill="karaoke">🎵 Active</div>' +
          '<div class="pill-tab" data-pill="advanced">📤 Post</div>' +
        '</div>' +

        '<div class="pill-panel open" data-pill="settings">' +
          renderSubKTab('kPre') +
        '</div>' +
        '<div class="pill-panel" data-pill="karaoke">' +
          renderSubKTab('kActive') +
        '</div>' +
        '<div class="pill-panel" data-pill="advanced">' +
          renderSubKTab('kPost') +
        '</div>' +
      '</div>' +

      // ---------- Panel 2: Style ----------
      '<div class="sub-mtab-panel sub-mtab-panel-styles" data-m="styles" role="tabpanel" style="display:' + (activeM === 'styles' ? 'block' : 'none') + ';">' +
        '<div id="sub-style-items"></div>' +
        '<div class="sub-style-headbar" id="sub-style-headbar">' +
          '<div class="sub-style-headbar-actions" id="sub-style-headbar-actions"></div>' +
          '<span id="sub-reset-all-styles" title="Reset tất cả style về vị trí/màu gốc">↺ ALL</span>' +
        '</div>' +
      '</div>' +

      // ---------- Panel 3: Hiệu ứng đặc biệt (Special Effect) ----------
      '<div class="sub-mtab-panel" data-m="effect" role="tabpanel" style="display:' + (activeM === 'effect' ? 'block' : 'none') + ';">' +
        '<div class="sub-style-headbar">' +
          '<span class="sub-styles-title">✨ Hiệu ứng đặc biệt <em class="sub-filter-hint">(áp dụng cho dòng không-karaoke)</em></span>' +
          '<span id="sub-reset-effect" title="Bỏ hiệu ứng (về None)">⟳ None</span>' +
        '</div>' +
        '<div class="g-row" style="margin-top:4px;">' +
          '<label style="white-space:nowrap;width:auto;min-width:52px;">Hiệu ứng</label>' +
          '<select id="g-specialEffect" style="flex:1;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.18);color:#dbe4ff;font-size:11px;border-radius:7px;padding:5px 6px;min-width:0;">' +
            getEffectOptionsHTML(gs.specialEffect) +
          '</select>' +
        '</div>' +
        '<div class="g-row">' +
          '<label style="white-space:nowrap;">Tốc độ</label>' +
          '<input type="range" id="g-effectSpeed" min="1" max="40" step="1" value="' + getEffectSpeedDisplay(gs) + '">' +
          '<input type="number" id="g-effectSpeedVal" value="' + getEffectSpeedDisplay(gs) + '" class="num-in" step="1" min="1" max="40">' +
        '</div>' +
        '<div class="g-row" id="sine-amp-row" style="display:' + ((gs.specialEffect === 'sine_wave') ? 'flex' : 'none') + ';">' +
          '<label style="white-space:nowrap;">Biên độ</label>' +
          '<input type="range" id="g-sineWaveAmplitude" min="2" max="30" step="1" value="' + (gs.sineWaveAmplitude != null ? gs.sineWaveAmplitude : 2) + '">' +
          '<input type="number" id="g-sineWaveAmplitudeVal" value="' + (gs.sineWaveAmplitude != null ? gs.sineWaveAmplitude : 2) + '" class="num-in" step="1" min="2" max="30">' +
        '</div>' +
        '<div class="sub-effect-hint">Gợi ý: hiệu ứng dùng màu/viền/blur hiện tại; chỉnh ở tab <b>Global</b> hoặc <b>Style</b>.</div>' +
      '</div>';
  }

  // ── Liquid-glass tab indicator:滑动 gradient pill ──
  function moveTabIndicator(bar, btn) {
    if (!bar || !btn) return;
    const ind = bar.querySelector('.sub-mtab-ind, .pill-ind, .nav-ind');
    if (!ind) return;
    // Đo bằng getBoundingClientRect tương đối so với bar → chính xác cả khi
    // thanh tab cuộn ngang, và mỗi nút tab luôn bằng nhau (không phụ thuộc nội dung).
    const br = bar.getBoundingClientRect();
    const btnR = btn.getBoundingClientRect();
    ind.style.width = btnR.width + 'px';
    ind.style.transform = 'translateX(' + (btnR.left - br.left) + 'px)';
  }

  // Render danh sách style dạng thanh tab NGANG (cuộn được) + panel chỉnh chi tiết
  // 1) Hàng tab ngang: mỗi style = 1 chip (tên style, marquee nếu dài)
  // 2) Panel chi tiết: hiển thị các thanh chỉnh cho style đang chọn
  // 3) Headbar "🎨 Style … ↺ ALL" được đặt dưới toàn bộ (xem buildSubPopupHTML)
  // ── Widget tăng/giảm nhanh (▲▼) cho ô nhập số KHÔNG có thanh trượt ──
  // Dùng trong menu cài đặt phụ đề (Style tab, All tab, Global tab). Bọc input number
  // với 2 nút mũi tên tăng/giảm theo bước cho sẵn; click nút sẽ điều chỉnh giá trị
  // và phát sự kiện input để logic renderer cập nhật như gõ tay.
  function numStepperHTML(inputHTML, step) {
    return '<span class="num-stepper">' +
        '<button type="button" class="num-step num-step-dn" data-step="' + step + '" title="Giảm ' + step + '" tabindex="-1">▼</button>' +
        inputHTML +
        '<button type="button" class="num-step num-step-up" data-step="' + step + '" title="Tăng ' + step + '" tabindex="-1">▲</button>' +
      '</span>';
  }
  // Delegate: bấm ▲▼ trong popup cài đặt → tăng/giảm ô số liền kề rồi phát 'input'
  function wireNumSteppers(root) {
    if (!root) return;
    if (root.__numSteppersWired) return;
    root.__numSteppersWired = true;
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('.num-step');
      if (!btn) return;
      e.preventDefault();
      const stepBox = btn.closest('.num-stepper');
      if (!stepBox) return;
      const input = stepBox.querySelector('input[type="number"], input:not([type])');
      if (!input) return;
      const delta = btn.classList.contains('num-step-up') ? 1 : -1;
      const step = parseFloat(btn.dataset.step) || 1;
      let v = parseFloat(input.value);
      if (!isFinite(v)) v = 0;
      v = Math.round((v + delta * step) * 100) / 100;
      const min = input.hasAttribute('min') ? parseFloat(input.min) : -Infinity;
      const max = input.hasAttribute('max') ? parseFloat(input.max) : Infinity;
      if (!isNaN(min) && v < min) v = min;
      if (!isNaN(max) && v > max) v = max;
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  // Tự động co/giãn chiều rộng ô nhập số theo số ký tự của giá trị hiển thị.
  // Đo chữ bằng canvas (chuẩn) rồi cộng thêm khoảng dành cho spin buttons ▲▼
  // của input[type=number] (~16 px) để ô hiển thị đủ cả mũi tên + chữ.
  function autoSizeNumInput(el) {
    if (!el || !el.style || !el.classList) return;
    if (!el.classList.contains('num-in') && el.id !== 'sub-ts-input') return;
    const v = (el.value != null ? String(el.value) : '') || '0';
    const cs = getComputedStyle(el);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const border = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    const minW = parseFloat(cs.minWidth) || 24;
    const maxW = parseFloat(cs.maxWidth) || 80;
    const ctx = autoSizeNumInput._ctx ||
      (autoSizeNumInput._ctx = document.createElement('canvas').getContext('2d'));
    ctx.font = (cs.fontStyle ? cs.fontStyle + ' ' : '') +
      (cs.fontVariant ? cs.fontVariant + ' ' : '') +
      (cs.fontWeight ? cs.fontWeight + ' ' : '') +
      (cs.fontSize || '10px') + ' / ' + (cs.lineHeight || 'normal') + ' ' + (cs.fontFamily || 'sans-serif');
    const textW = ctx.measureText(v).width;
    // input[type=number] có spin buttons ▲▼ chiếm ~16 px bên phải; text input / textarea thì 0.
    const spinW = (el.type === 'number') ? 16 : 0;
    el.style.width = Math.max(minW, Math.min(maxW, Math.ceil(textW + padL + padR + border + spinW + 2))) + 'px';
  }

  // Co tất cả ô số trong toàn bộ panel phụ đề về đúng độ rộng nội dung (gọi sau khi dựng).
  function autoSizeAllNumInputs(root) {
    if (!root) return;
    const els = root.querySelectorAll('.num-in, #sub-ts-input');
    for (let i = 0; i < els.length; i++) autoSizeNumInput(els[i]);
  }

  function renderSubStyleItems() {
    const container = $('#sub-style-items');
    if (!container) return;
    container.innerHTML = '';
    const usedStyles = new Set();
    (State.subtitles || []).forEach((sub) => { if (sub.style) usedStyles.add(sub.style); });
    const priority = (n) => {
      n = String(n).toLowerCase();
      return n.includes('viet') ? 1 : n.includes('roma') ? 2 : n.includes('kanji') ? 3 : 99;
    };
    const names = Object.keys(State.styleSettings || {})
      .filter((sName) => usedStyles.has(sName))
      .sort((a, b) => priority(a) - priority(b));

    // Không có style nào khả dụng → hướng dẫn người dùng
    if (!names.length) {
      container.innerHTML = '<div class="sub-no-style">Chưa có phụ đề / style nào để điều chỉnh. Hãy phát một bài có file .ass trước.</div>';
      return;
    }

    // Style đang chọn (giữ ổn định qua các lần re-render)
    if (!State._subActiveStyle || !names.includes(State._subActiveStyle)) {
      State._subActiveStyle = names[0];
    }
    const active = State._subActiveStyle;

    // ── Hàng tab ngang, cuộn được ──
    const tabRow = document.createElement('div');
    tabRow.className = 'style-tabs';
    names.forEach((sName) => {
      const s = State.styleSettings[sName];
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'style-chip' + (sName === active ? ' active' : '') + (s.visible ? '' : ' chip-hidden');
      chip.dataset.style = sName;
      chip.title = 'Style: ' + sName;
      // Tên style: >10 ký tự → marquee chạy qua lại giống tên file .ass
      var chipName = sName.length > 10
        ? '<span class="style-chip-name style-chip-marquee" title="' + esc(sName) + '"><span class="sub-ctx-scroll"><span class="sub-ctx-text">' + esc(sName) + '</span><span class="sub-ctx-text">' + esc(sName) + '</span></span></span>'
        : '<span class="style-chip-name">' + esc(sName) + '</span>';
      chip.innerHTML = chipName;
      // Chọn chip → hiện panel chi tiết của style đó
      chip.addEventListener('click', () => {
        if (tabRow._dragged) { tabRow._dragged = false; return; }
        if (State._subActiveStyle === sName) return;
        State._subActiveStyle = sName;
        renderSubStyleItems();
      });
      tabRow.appendChild(chip);
    });
    container.appendChild(tabRow);

    // Kéo chuột để cuộn ngang trên desktop
    let isDown = false, startX = 0, scrollLeft = 0;
    tabRow.addEventListener('mousedown', (e) => {
      isDown = true; startX = e.pageX - tabRow.offsetLeft; scrollLeft = tabRow.scrollLeft;
    });
    tabRow.addEventListener('mouseleave', () => { isDown = false; tabRow.classList.remove('dragging'); });
    tabRow.addEventListener('mouseup', () => { isDown = false; tabRow.classList.remove('dragging'); });
    tabRow.addEventListener('mousemove', (e) => {
      if (!isDown) return;
      e.preventDefault();
      const x = e.pageX - tabRow.offsetLeft;
      const moved = x - startX;
      if (Math.abs(moved) > 4) tabRow._dragged = true;
      tabRow.classList.add('dragging');
      tabRow.scrollLeft = scrollLeft - moved;
    });

    // Cuộn chip đang chọn vào tầm nhìn
    requestAnimationFrame(() => {
      const act = tabRow.querySelector('.style-chip.active');
      if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    });

    // ── Panel chi tiết cho style đang chọn ──
    const s = State.styleSettings[active];
    const detail = document.createElement('div');
    detail.className = 'style-detail';
    detail.innerHTML =
        '<div class="pos-row"><span class="pos-lab">X</span>' +
          '<input type="range" data-style="' + esc(active) + '" data-type="posX" min="0" max="' + (State.playResX * 2) + '" value="' + (s.posX || 0) + '">' +
          '<input type="number" value="' + (s.posX || 0) + '" class="num-in" data-style="' + esc(active) + '" data-type="posX">' +
        '</div>' +
        '<div class="pos-row"><span class="pos-lab">Y</span>' +
          '<input type="range" data-style="' + esc(active) + '" data-type="posY" min="0" max="' + (State.playResY * 2) + '" value="' + (s.posY || 0) + '">' +
          '<input type="number" value="' + (s.posY || 0) + '" class="num-in" data-style="' + esc(active) + '" data-type="posY">' +
        '</div>' +
          '<div class="adv-grid">' +
            '<div class="adv-cell"><span class="adv-lab">1C</span><input type="color" data-style="' + esc(active) + '" data-type="color1" value="' + (s.color1 || '#ffffff') + '"></div>' +
            '<div class="adv-cell"><span class="adv-lab">2C</span><input type="color" data-style="' + esc(active) + '" data-type="color2" value="' + (s.color2 || '#ffffff') + '"></div>' +
            '<div class="adv-cell"><span class="adv-lab">3C</span><input type="color" data-style="' + esc(active) + '" data-type="color3" value="' + (s.color3 || '#000000') + '"></div>' +
          '</div>' +
          '<div class="adv-grid adv-grid-num">' +
            '<div class="adv-cell adv-cell-num"><span class="adv-lab">Cỡ chữ</span>' + numStepperHTML('<input type="number" data-style="' + esc(active) + '" data-type="fontSize" min="10" max="200" step="1" value="' + (s.fontSize || s.origFontSize || 25) + '">', 1) + '</div>' +
            '<div class="adv-cell adv-cell-num"><span class="adv-lab">Viền chữ</span>' + numStepperHTML('<input type="number" data-style="' + esc(active) + '" data-type="outlineWidth" min="0" max="30" step="1" value="' + (s.outlineWidth || 2) + '">', 1) + '</div>' +
            '<div class="adv-cell adv-cell-num"><span class="adv-lab">Blur</span>' + numStepperHTML('<input type="number" data-style="' + esc(active) + '" data-type="blur" min="0" max="50" step="1" value="' + (s.blur != null ? s.blur : 2) + '">', 1) + '</div>' +
          '</div>';
    container.appendChild(detail);

    // ── Headbar actions: icon ẩn/hiện + Reset Style cho style đang chọn ──
    const headActions = $('#sub-style-headbar-actions');
    if (headActions) {
      headActions.innerHTML =
        '<span class="headbar-style-name">' + esc(active) + '</span>' +
        '<button type="button" class="headbar-btn headbar-vis-btn" title="' + (s.visible ? 'Ẩn' : 'Hiện') + ' style này">' +
          (s.visible ? '👁️' : '🚫') + ' <span>' + (s.visible ? 'Ẩn' : 'Hiện') + '</span>' +
        '</button>' +
        '<button type="button" class="headbar-btn headbar-reset-btn" title="Reset style này về gốc">⟳ <span>Reset Style</span></button>';
      headActions.querySelector('.headbar-vis-btn').onclick = () => {
        s.visible = !s.visible;
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
        renderSubStyleItems();
      };
      headActions.querySelector('.headbar-reset-btn').onclick = () => {
        resetOneStyle(s);
        saveSubSettings();
        renderSubStyleItems();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
    }

    // Ô số mới vừa được dựng trong panel detail — co/giãn cho vừa số ký tự giá trị.
    autoSizeAllNumInputs(container);
  }

  // Reset một style về vị trí / màu gốc (dùng bởi nút Reset Style và ↺ ALL)
  function resetOneStyle(s) {
    const a = s.origAlign || s.align || 2;
    const mL = (s.origMarginL !== undefined && s.origMarginL !== null) ? s.origMarginL : (s.marginL || 10);
    const mR = (s.origMarginR !== undefined && s.origMarginR !== null) ? s.origMarginR : (s.marginR || 10);
    const mV = (s.origMarginV !== undefined && s.origMarginV !== null) ? s.origMarginV : (s.marginV || 10);
    s.posX = assAnchorX(a, mL, mR, State.playResX);
    s.posY = assAnchorY(a, mV, State.playResY);
    s.posOverridden = false;   // trả về toạ độ tự động theo Alignment + Margin
    s.color1 = s.origColor1 || '#ffffff';
    s.color2 = s.origColor2 || s.color1 || '#ffffff';
    s.color3 = s.origColor3 || '#000000';
    s.fontSize = s.origFontSize || s.fontSize || 25;
    s.outlineWidth = s.origOutlineWidth || s.outlineWidth || 2;
  }
function setupSubPopupEvents() {
    const popup = _subPopupEl;
    if (!popup) return;

    // API tăng/giảm ▲▼ cho các ô số không có thanh trượt
    wireNumSteppers(popup);

    // ── Khởi tạo liquid-glass indicator cho các tab bar ──
    const mtabs = popup.querySelector('.sub-mtabs');
    const activeM = popup.querySelector('.sub-mtab.active');
    if (mtabs && activeM) moveTabIndicator(mtabs, activeM);
    const ptabs = popup.querySelector('.pill-tabs');
    const activeP = popup.querySelector('.pill-tab.active');
    if (ptabs && activeP) moveTabIndicator(ptabs, activeP);

    // Panel co dinh kieu chat: khong keo. Dong bang X / Esc / bam ngoai.

    // Dong panel khi bam ben ngoai (dang ky 1 lan de tranh trung lap khi setupSubPopupEvents goi lai)
    if (!window.__subCloseOutBound) {
      window.__subCloseOutBound = true;
      document.addEventListener('mousedown', function __subCloseOutside(e) {
        if (!isSubPanelOpen()) return;
        const btn1 = $('#videoSubSettingsBtn');
        const btn2 = $('#videoSubSettingsBtn2');
        if (_subPopupEl.contains(e.target) || (btn1 && btn1.contains(e.target)) || (btn2 && btn2.contains(e.target))) return;
        if (!State.subSettings || !State.subSettings.closeOnClickOutside) return;
        hideSubPanel();
      });
    }

    // Dong panel khi bam phim Esc (dang ky 1 lan)
    if (!window.__subEscapeBound) {
      window.__subEscapeBound = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isSubPanelOpen()) hideSubPanel();
      });
    }

    // ===== 4 tab lớn: Global / All / Style / Effect =====
    popup.querySelectorAll('.sub-mtab').forEach((tab) => {
      tab.onclick = () => {
        const m = tab.dataset.m;
        State._subActiveTab = m;
        try { localStorage.setItem(SUB_ACTIVE_TAB_KEY, m); } catch (_e) { /* ignore */ }
        if (m === 'common' || m === 'styles') {
          const useCommon = (m === 'common');
          State.subSettings.useGlobalStyles = useCommon;
          Object.keys(State.styleSettings || {}).forEach((name) => {
            State.styleSettings[name].override = !useCommon;
          });
        }
        // Cập nhật active + mode-on cho tất cả tab
        popup.querySelectorAll('.sub-mtab').forEach((x) => {
          x.classList.toggle('active', x === tab);
          // mode-on: luôn highlight 1 trong 2 tab Global/Style
          const isModeTab = (x.dataset.m === 'common' || x.dataset.m === 'styles');
          if (isModeTab) {
            const isGlobalMode = !!State.subSettings.useGlobalStyles;
            x.classList.toggle('mode-on', (x.dataset.m === 'common') === isGlobalMode);
          }
        });
        popup.querySelectorAll('.sub-mtab-panel').forEach((p) => {
          p.style.display = (p.dataset.m === m) ? 'block' : 'none';
        });
        // Cuộn thanh tab NGANG để đưa tab vào giữa — chỉ cuộn .sub-mtabs, KHÔNG dùng
        // scrollIntoView vì nó cũng cuộn dọc panel/trang (block:'nearest') khiến thanh
        // 4 tab bị dịch/co bất thường trên mobile (hiện tượng "thu nhỏ thành hình chữ nhật").
        const bar = popup.querySelector('.sub-mtabs');
        if (bar && bar.scrollTo) {
          const btnRect = tab.getBoundingClientRect();
          bar.scrollTo({ left: Math.max(0, tab.offsetLeft - (bar.clientWidth - btnRect.width) / 2), behavior: 'smooth' });
        }
        moveTabIndicator(bar, tab);
        if (m === 'styles') renderSubStyleItems();
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
    });

    // ===== Hiệu ứng đặc biệt (tab Effect) =====
    const effSelect = popup.querySelector('#g-specialEffect');
    const ampRow = popup.querySelector('#sine-amp-row');
    const speedSlider = popup.querySelector('#g-effectSpeed');
    const speedVal = popup.querySelector('#g-effectSpeedVal');
    const ampSlider = popup.querySelector('#g-sineWaveAmplitude');
    const ampVal = popup.querySelector('#g-sineWaveAmplitudeVal');
    const syncEffUI = () => {
      const eff = (State.subSettings && State.subSettings.specialEffect) || 'none';
      if (ampRow) ampRow.style.display = (eff === 'sine_wave') ? 'flex' : 'none';
      const sp = getEffectSpeedDisplay(State.subSettings || {});
      if (speedSlider) speedSlider.value = sp;
      if (speedVal) speedVal.value = sp;
    };
    if (effSelect) {
      effSelect.onchange = () => {
        State.subSettings.specialEffect = effSelect.value;
        if (!State.subSettings.effectSpeed) State.subSettings.effectSpeed = {};
        syncEffUI();
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
    }
    const bindSpeed = () => {
      if (speedSlider) speedSlider.oninput = () => {
        const v = Number(speedSlider.value) || 1;
        if (!State.subSettings.effectSpeed) State.subSettings.effectSpeed = {};
        State.subSettings.effectSpeed[State.subSettings.specialEffect || 'none'] = v;
        if (speedVal) speedVal.value = v;
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
      if (speedVal) speedVal.onchange = () => {
        const v = Number(speedVal.value) || 1;
        if (!State.subSettings.effectSpeed) State.subSettings.effectSpeed = {};
        State.subSettings.effectSpeed[State.subSettings.specialEffect || 'none'] = v;
        if (speedSlider) speedSlider.value = v;
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
    };
    bindSpeed();
    const bindAmp = () => {
      if (ampSlider) ampSlider.oninput = () => {
        const v = Number(ampSlider.value) || 2;
        State.subSettings.sineWaveAmplitude = v;
        if (ampVal) ampVal.value = v;
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
      if (ampVal) ampVal.onchange = () => {
        const v = Number(ampVal.value) || 2;
        State.subSettings.sineWaveAmplitude = v;
        if (ampSlider) ampSlider.value = v;
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
    };
    bindAmp();
    const effReset = popup.querySelector('#sub-reset-effect');
    if (effReset) {
      effReset.onclick = () => {
        State.subSettings.specialEffect = 'none';
        if (!State.subSettings.effectSpeed) State.subSettings.effectSpeed = {};
        syncEffUI();
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
        toast('Đã bỏ hiệu ứng (None).', 'info', 1400);
      };
    }


    // Pill tabs (Pre / Active / Post) — karaoke
    popup.querySelectorAll('.pill-tab').forEach((t) => {
      t.onclick = () => {
        popup.querySelectorAll('.pill-tab').forEach((x) => x.classList.remove('active'));
        popup.querySelectorAll('.pill-panel').forEach((x) => x.classList.remove('open'));
        t.classList.add('active');
        const panel = popup.querySelector('.pill-panel[data-pill="' + t.dataset.pill + '"]');
        if (panel) panel.classList.add('open');
        // liquid glass indicator
        const bar = popup.querySelector('.pill-tabs');
        moveTabIndicator(bar, t);
      };
    });

    // Karaoke Pre/Active/Post tabs
    popup.querySelectorAll('.k-tab-btn').forEach((btn) => {
      btn.onclick = () => {
        popup.querySelectorAll('.k-tab-btn').forEach((x) => x.classList.remove('active'));
        popup.querySelectorAll('.k-tab-content').forEach((x) => x.style.display = 'none');
        btn.classList.add('active');
        const map = { pre: $('#sub-k-pre-panel'), active: $('#sub-k-active-panel'), post: $('#sub-k-post-panel') };
        const t = map[btn.dataset.tab];
        if (t) t.style.display = 'block';
      };
    });

    // Đóng + Reset toàn bộ
    const closeBtn = popup.querySelector('#subPanelClose') || popup.querySelector('#sub-settings-close');
    if (closeBtn) closeBtn.onclick = () => hideSubPanel();
    // Nút Reset (gần ✕ trên header): xoá toàn bộ cài đặt + cache của video/file .ass hiện tại
    const resetCtxBtn = popup.querySelector('#subResetCtx');
    if (resetCtxBtn) resetCtxBtn.onclick = async () => {
      const ok = await inlineConfirm(resetCtxBtn, 'Xoá toàn bộ cài đặt + cache của video này? (không ảnh hưởng video khác)', 'Xoá');
      if (!ok) return;
      const store = readSubStore();
      const ctx = currentSubContext();
      delete store[ctx];
      writeSubStore(store);
      // Xoá luôn content .ass của video này khỏi Phụ đề Cache (nếu là file .ass từ GitHub/cache)
      if (State.currentSong && isAssSongId(State.currentSong.id)) {
        const fname = State.currentSong.id.slice(4);
        const assCache = readAssCache();
        if (assCache[fname] && assCache[fname].text) {
          delete assCache[fname];
          writeAssCache(assCache);
          // Gỡ bản đang trộn từ cache (nếu có) khỏi danh sách hiển thị
          State.subsFiles = (State.subsFiles || []).filter((f) => !(f.cached && f.name === fname));
          renderAssCacheList();
          renderAssStatus();
        }
      }
      // Về mặc định
      State.subSettings = JSON.parse(JSON.stringify(SUB_SETTINGS_DEFAULTS));
      State.timeShiftMs = 0;
      const tsIn = popup.querySelector('#sub-ts-input');
      if (tsIn) tsIn.value = '0';
      // nạp lại style gốc từ .ass hiện tại
      if (State.subtitles.length && State.rawAssText) {
        try {
          const parsed = parseAssEngine(State.rawAssText);
          State.subtitles = parsed.subtitles;
          State.styleSettings = parsed.styleSettings;
        } catch (_e) { }
      }
      // dựng lại popup với giá trị mới
      rerenderSubPanel();
      showSubPanel();
      renderSubStyleItems();
      if (State.subsEnabled) updateCurrentSubtitle();
      toast('Đã xoá toàn bộ cài đặt + cache của video này.', 'info', 1800);
    };
    // Nút 🗑️ ALL (đầu header): xoá TOÀN BỘ config + cache cho TẤT CẢ video
    const resetAllBtn = popup.querySelector('#subResetAll');
    if (resetAllBtn) resetAllBtn.onclick = async () => {
      const ok = await inlineConfirm(resetAllBtn, 'Xoá TOÀN BỘ config + cache của TẤT CẢ video? Hành động này không thể hoàn tác!', 'Xoá tất cả');
      if (!ok) return;
      writeSubStore({});
      // Xoá toàn bộ cache GitHub: content .ass + danh sách file (tải lại 1 lần khi mở lại trang)
      try { localStorage.removeItem(ASS_CACHE_KEY); } catch (_e) { /* ignore */ }
      clearAssListCache();
      State.subsFiles = (State.subsFiles || []).filter((f) => !f.cached);
      renderAssCacheList();
      renderAssStatus();
      // Về mặc định cho video đang phát
      State.subSettings = JSON.parse(JSON.stringify(SUB_SETTINGS_DEFAULTS));
      State.timeShiftMs = 0;
      const tsIn = popup.querySelector('#sub-ts-input');
      if (tsIn) tsIn.value = '0';
      if (State.subtitles.length && State.rawAssText) {
        try {
          const parsed = parseAssEngine(State.rawAssText);
          State.subtitles = parsed.subtitles;
          State.styleSettings = parsed.styleSettings;
        } catch (_e) { }
      }
      rerenderSubPanel();
      showSubPanel();
      renderSubStyleItems();
      if (State.subsEnabled) updateCurrentSubtitle();
      toast('Đã xoá TOÀN BỘ cấu hình + cache phụ đề.', 'info', 1800);
    };
    const resetBtn = popup.querySelector('#sub-settings-reset');
    if (resetBtn) resetBtn.onclick = () => {
      State.subSettings = JSON.parse(JSON.stringify(SUB_SETTINGS_DEFAULTS));
      State.timeShiftMs = 0;
      const tsIn = popup.querySelector('#sub-ts-input');
      if (tsIn) tsIn.value = '0';
      saveSubSettings();
      // nạp lại style gốc từ .ass hiện tại
      if (State.subtitles.length && State.rawAssText) {
        try {
          const parsed = parseAssEngine(State.rawAssText);
          State.subtitles = parsed.subtitles;
          State.styleSettings = parsed.styleSettings;
        } catch (_e) { }
      }
      // dựng lại popup với giá trị mới
      rerenderSubPanel();
      showSubPanel();
      renderSubStyleItems();
      if (State.subsEnabled) updateCurrentSubtitle();
      toast('Đã reset cài đặt chung (Global).', 'info', 1800);
    };

    // ── Nút reset khoảng cách chữ (⟳ bên phải slider) ──
    const lspResetBtn = popup.querySelector('#sub-lsp-reset');
    if (lspResetBtn) {
      lspResetBtn.onclick = () => {
        const defaultLSP = SUB_SETTINGS_DEFAULTS.letterSpacing || 0.3;
        State.subSettings.letterSpacing = defaultLSP;
        const lspR = popup.querySelector('#g-letterSpacing');
        const lspV = popup.querySelector('#g-letterSpacingVal');
        if (lspR) lspR.value = defaultLSP;
        if (lspV) lspV.value = defaultLSP;
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
    }

    // Reset tất cả style về vị trí / màu gốc
    const resetAll = popup.querySelector('#sub-reset-all-styles');
    if (resetAll) {
      resetAll.onclick = () => {
        Object.keys(State.styleSettings || {}).forEach((sName) => {
          const s = State.styleSettings[sName];
          const a = s.origAlign || s.align || 2;
          const mL = (s.origMarginL !== undefined && s.origMarginL !== null) ? s.origMarginL : (s.marginL || 10);
          const mR = (s.origMarginR !== undefined && s.origMarginR !== null) ? s.origMarginR : (s.marginR || 10);
          const mV = (s.origMarginV !== undefined && s.origMarginV !== null) ? s.origMarginV : (s.marginV || 10);
          s.posX = assAnchorX(a, mL, mR, State.playResX);
          s.posY = assAnchorY(a, mV, State.playResY);
          s.posOverridden = false;
          s.color1 = s.origColor1 || '#ffffff';
          s.color2 = s.origColor2 || s.color1 || '#ffffff';
          s.color3 = s.origColor3 || '#000000';
          s.fontSize = s.origFontSize || s.fontSize || 25;
          s.outlineWidth = s.origOutlineWidth || s.outlineWidth || 2;
        });
        saveSubSettings();
        renderSubStyleItems();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
    }
    // Format B/I/U/S
    ['isBold', 'isItalic', 'isUnderline', 'isStrike'].forEach((key) => {
      const btn = popup.querySelector('#sub-btn-' + key);
      if (btn) btn.onclick = () => {
        State.subSettings[key] = !State.subSettings[key];
        btn.classList.toggle('active');
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      };
    });

    // Reset thanh công cụ chung: cỡ chữ về 100%, bỏ chọn B/I/U/S, font về mặc định
    const gtbReset = popup.querySelector('#sub-gtb-reset');
    if (gtbReset) gtbReset.onclick = () => {
      State.subSettings.fontScale = 100;
      State.subSettings.isBold = false;
      State.subSettings.isItalic = false;
      State.subSettings.isUnderline = false;
      State.subSettings.isStrike = false;
      State.subSettings.fontFamily = SUB_SETTINGS_DEFAULTS.fontFamily;
      // cập nhật giao diện
      const fsR = popup.querySelector('#g-fontScale');
      const fsV = popup.querySelector('#g-fontScaleVal');
      if (fsR) fsR.value = '100';
      if (fsV) fsV.value = '100';
      const fontSel = popup.querySelector('#sub-fontSelect');
      if (fontSel) fontSel.value = State.subSettings.fontFamily;
      ['isBold', 'isItalic', 'isUnderline', 'isStrike'].forEach((key) => {
        const btn = popup.querySelector('#sub-btn-' + key);
        if (btn) btn.classList.remove('active');
      });
      saveSubSettings();
      if (State.subsEnabled) updateCurrentSubtitle();
      toast('Đã reset thanh công cụ phụ đề (font / cỡ chữ / B I U S).', 'info', 1800);
    };

    // Timeshift: −100 / +100 / nhập trực tiếp / đặt lại 0
    const tsInput = popup.querySelector('#sub-ts-input');
    if (tsInput) {
      const setTs = (v) => {
        State.timeShiftMs = v;
        tsInput.value = v;
        autoSizeNumInput(tsInput);
        if (State.subsEnabled) updateCurrentSubtitle();
      };
      const decBtn = popup.querySelector('#sub-ts-dec');
      if (decBtn) decBtn.onclick = () => setTs((parseInt(tsInput.value, 10) || 0) - 100);
      const incBtn = popup.querySelector('#sub-ts-inc');
      if (incBtn) incBtn.onclick = () => setTs((parseInt(tsInput.value, 10) || 0) + 100);
      const zeroBtn = popup.querySelector('#sub-ts-zero');
      if (zeroBtn) zeroBtn.onclick = () => setTs(0);
      tsInput.addEventListener('change', () => {
        setTs(parseInt(tsInput.value, 10) || 0);
      });
      // Tải file .ass đã shift time về máy với đúng tên "youtubeID_tiêu đề.ass"
      const dlBtn = popup.querySelector('#sub-ts-dl');
      if (dlBtn) dlBtn.onclick = () => {
        const offset = parseInt(tsInput.value, 10) || 0;
        if (!State.rawAssText) {
          toast('Chưa có file .ass nào đang load. Hãy mở một video có phụ đề .ass trước.', 'error', 4000);
          return;
        }
        const shifted = shiftAssTimestamps(State.rawAssText, offset);
        let fname = 'subtitle.ass';
        const s = State.currentSong;
        // Lấy youtube_id + tiêu đề từ tên file .ass (nếu đang phát ass) hoặc từ currentSong
        if (s && s.ass_file && parseAssYoutubeId(s.ass_file)) {
          const yid = parseAssYoutubeId(s.ass_file);
          const title = stripAssTitle(s.ass_file);
          fname = yid + (title ? '_' + sanitizeAssTitle(title) : '') + '.ass';
        } else if (s && s.youtube_id) {
          fname = s.youtube_id + (s.title ? '_' + sanitizeAssTitle(String(s.title)) : '') + '.ass';
        }
        const blob = new Blob([shifted], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fname;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
        toast('Đã tải về: ' + fname + (offset ? ' (shift ' + offset + 'ms)' : ''), 'success', 2600);
      };
    }

    // Font select
    const fontSel = popup.querySelector('#sub-fontSelect');
    if (fontSel) {
      fontSel.addEventListener('change', () => {
        if (fontSel.value === 'custom') {
          const pick = prompt('Nhập tên font đã cài trên máy:', State.subSettings.fontFamily);
          if (pick && pick.trim()) {
            fontSel.insertAdjacentHTML('beforeend', '<option value="' + pick.trim() + '">' + pick.trim() + '</option>');
            State.subSettings.fontFamily = pick.trim();
            fontSel.value = pick.trim();
          }
        } else {
          State.subSettings.fontFamily = fontSel.value;
        }
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      });
    }
    // Input chính: global g-*, karaoke data-k, per-style data-style
    popup.addEventListener('input', (e) => {
      const t = e.target;
      const id = t.id, style = t.getAttribute('data-style'), type = t.getAttribute('data-type'), kTab = t.getAttribute('data-k');
      const val = t.type === 'checkbox' ? t.checked : t.value;
      // Ô số tự động co/giãn độ rộng theo số ký tự giá trị vừa nhập.
      autoSizeNumInput(t);
      if (kTab) {
        if (kTab === 'fs') {
          // Cỡ chữ CHUNG: dùng cho cả 3 tab karaoke + style không karaoke
          State.subSettings.fontSize = (t.type === 'number' || t.type === 'range') ? parseFloat(val) : val;
          const row = t.closest('.g-row');
          if (row) {
            const pair = row.querySelector('input[data-k="fs"][data-type="fs"][type="' + (t.type === 'range' ? 'number' : 'range') + '"]');
            if (pair) { pair.value = val; autoSizeNumInput(pair); }
          }
        } else {
        if (!State.subSettings[kTab]) State.subSettings[kTab] = Object.assign({}, SUB_SETTINGS_DEFAULTS[kTab]);
        let stored = val;
        if (type === 'zoom') {
          // Ô zoom hiển thị theo % nhưng engine lưu dạng tỷ lệ (1.0 / 1.1 ...)
          stored = (parseFloat(val) || 0) / 100;
        } else if (t.type === 'number' || t.type === 'range') {
          stored = parseFloat(val);
        }
        State.subSettings[kTab][type] = stored;
        const row = t.closest('.g-row');
        if (row) {
          const pair = row.querySelector('input[data-k="' + kTab + '"][data-type="' + type + '"][type="' + (t.type === 'range' ? 'number' : 'range') + '"]');
          if (pair) { pair.value = val; autoSizeNumInput(pair); }
        }
        }
      } else if (style) {
        const s = State.styleSettings[style];
        if (!s) return;
        // Trong "Cài đặt từng style", mọi thay đổi đều là per-style override trực tiếp
        s[type] = (t.type === 'number' || t.type === 'range') ? parseFloat(val) : val;
        // Người dùng chủ động kéo X/Y → tạm ngừng dùng toạ độ tự động theo Margin/Alignment
        // để không bị renderer ghi đè mỗi lần vẽ (renderAssCue vẫn hoạt động trong tab "Chung").
        if (type === 'posX' || type === 'posY') s.posOverridden = true;
        const row = t.closest('.g-row, .pos-row');
        if (row) {
          const sibling = row.querySelector('input[data-type="' + type + '"][type="' + (t.type === 'range' ? 'number' : 'range') + '"]');
          if (sibling) { sibling.value = val; autoSizeNumInput(sibling); }
        }
      } else if (id) {
        let key = id.replace('g-', '').replace('Val', '');
        if (key === 'textZoom') {
          State.subSettings.textZoom = parseFloat(val) / 100;
        } else if (key === 'color1' || key === 'color3' || key === 'boxColor' || key === 'fontFamily') {
          State.subSettings[key] = val;
        } else if (t.type === 'checkbox') {
          State.subSettings[key] = t.checked;
        } else {
          State.subSettings[key] = parseFloat(val);
        }
        const pair = document.getElementById(id.includes('Val') ? id.replace('Val', '') : id + 'Val');
        if (pair && pair.id !== id) { pair.value = val; autoSizeNumInput(pair); }
      }
      saveSubSettings();
      if (State.subsEnabled) updateCurrentSubtitle();
    });

    // Close on click outside checkbox
    const clo = popup.querySelector('#sub-close-outside');
    if (clo) {
      clo.addEventListener('change', () => {
        State.subSettings.closeOnClickOutside = clo.checked;
        saveSubSettings();
      });
    }

    // Bat/tat dieu khien YouTube (controls=1/0) o trong panel
    const subYtBtn = popup.querySelector('#subYtControlsToggle');
    if (subYtBtn) {
      subYtBtn.textContent = State.ytControlsEnabled ? 'YT 🔊' : 'YT 🔇';
      subYtBtn.addEventListener('click', () => {
        toggleYtControls(!State.ytControlsEnabled);
        subYtBtn.textContent = State.ytControlsEnabled ? 'YT 🔊' : 'YT 🔇';
      });
    }
    // Tự xuống dòng khi chữ dài checkbox
    const aw = popup.querySelector('#g-autoWrap');
    if (aw) {
      aw.addEventListener('change', () => {
        State.subSettings.autoWrap = aw.checked;
        saveSubSettings();
        if (State.subsEnabled) updateCurrentSubtitle();
      });
    }
    // ── Backup GỘP: settings + cache → 1 file JSON ──
    const bkpBtn = popup.querySelector('#sub-backup');
    if (bkpBtn) {
      bkpBtn.addEventListener('click', () => {
        try {
          const store = readSubStore();
          const cache = readAssCache();
          const data = JSON.stringify({
            app: 'kullanime',
            type: 'full-backup',
            exported: new Date().toISOString(),
            store: store,
            cache: cache
          }, null, 2);
          const blob = new Blob([data], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'kullanime-backup.json';
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
          toast('Đã xuất backup (settings + ' + Object.keys(cache).length + ' cached ASS) ✅', 'success', 2600);
        } catch (_e) { toast('Không thể tạo file backup.', 'error'); }
      });
    }
    // ── Restore GỘP: settings + cache từ 1 file JSON ──
    const rstBtn = popup.querySelector('#sub-restore');
    if (rstBtn) {
      rstBtn.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'application/json,.json';
        input.onchange = async () => {
          const file = input.files && input.files[0];
          if (!file) return;
          try {
            const text = await file.text();
            const data = JSON.parse(text);
            const newStore = (data && data.store && typeof data.store === 'object') ? data.store : null;
            const newCache = (data && data.cache && typeof data.cache === 'object') ? data.cache : null;
            if (!newStore && !newCache) throw new Error('File backup trống');

            let msg = 'Đã khôi phục ✅';
            // Restore settings
            if (newStore && Object.keys(newStore).length > 0) {
              writeSubStore(newStore);
              State.subSettings = loadSubSettings();
              activateSubContext();
              rerenderSubPanel();
              showSubPanel();
              renderSubStyleItems();
              updateSubsToggleUI();
              if (State.subsEnabled) updateCurrentSubtitle();
              msg = 'Settings đã khôi phục';
            }
            // Restore cache (hợp nhất)
            if (newCache && Object.keys(newCache).length > 0) {
              const existing = readAssCache();
              Object.assign(existing, newCache);
              writeAssCache(existing);
              mergeAssCacheIntoSubs();
              renderAssCacheList();
              renderAssStatus();
              msg += ' + Cache: ' + Object.keys(existing).length + ' file';
            }
            toast(msg + ' ✅', 'success', 2600);
          } catch (err) {
            toast('File backup không hợp lệ: ' + (err.message || 'lỗi'), 'error', 4000);
          }
        };
        input.click();
      });
    }
  }
  /* ──────────────────────────────────────────────────────
     8. RENDER ANIME GRID + FILTER
     ────────────────────────────────────────────────────── */
  // Mốc thời gian "hoạt động gần nhất" của 1 anime = thời điểm mới nhất trong
  // created_at / updated_at. Dùng cho chế độ sắp xếp "Gần đây" để anime vừa
  // thêm mới lẫn vừa cập nhật (bấm 🌸/♥, sửa thông tin) đều lên đầu danh sách.
  function recentStamp(a) {
    const c = a && a.created_at ? Date.parse(a.created_at) : NaN;
    const u = a && a.updated_at ? Date.parse(a.updated_at) : NaN;
    return Math.max(isNaN(c) ? 0 : c, isNaN(u) ? 0 : u);
  }

  // Mốc ngày phát hành đầu tiên của anime — dùng cho chế độ sắp xếp "Phát hành".
  // start_date lưu dạng chuỗi "YYYY-MM-DD" (một phần có thể chỉ có "YYYY" hoặc
  // "YYYY-MM"); chuẩn hoá về UTC để không lệt theo múi giờ của máy người xem.
  // Anime chưa có start_date thì lùi về trường `year` để không bị đẩy xuống đáy.
  function releaseStamp(a) {
    const s = String((a && a.start_date) || '').trim();
    if (s) {
      let t = NaN;
      if (/^\d{4}$/.test(s)) t = Date.parse(s + '-01-01T00:00:00Z');
      else if (/^\d{4}-\d{2}$/.test(s)) t = Date.parse(s + '-01T00:00:00Z');
      else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) t = Date.parse(s + 'T00:00:00Z');
      else t = Date.parse(s);
      if (!isNaN(t)) return t;
    }
    const y = parseInt(a && a.year, 10);
    return isNaN(y) ? 0 : Date.UTC(y, 0, 1);
  }

  function renderAnimeGrid(quiet) {
    const grid = $('#animeGrid');
    const empty = $('#animeEmpty');
    const search = $('#animeSearch').value.trim().toLowerCase();
    const status = $('#statusFilter').value;
    syncFilterOptions(); // chỉ dựng lại options 3 select lọc khi DỮ LIỆU đổi (xem hàm)
    updateFilterBadge();

    let list = State.animes.slice();
    // Trang chủ = list ADMIN duy nhất: chỉ anime ĐÃ DUYỆT (is_approved !== false).
    // Anime member mới thêm (chờ duyệt) chỉ hiện ở panel Quản trị để admin duyệt,
    // KHÔNG lên trang chủ. (RLS cũng chặn ở server — đây là lớp hiển thị.)
    // Chế độ list user (mine/user) do RPC get_public_list đã lọc — giữ nguyên.
    if (State.listMode === 'admin') {
      list = list.filter((a) => a && a.is_approved !== false);
    } else if (State.listItems) list = State.listItems.slice();

    // Lọc trạng thái (tình trạng phát hành của anime)
    if (status !== 'all') {
      list = list.filter((a) => String(a.status || '').toLowerCase() === String(status).toLowerCase());
    }
    // Lọc thể loại — danh sách tự liệt kê toàn bộ thể loại đã lưu
    const genre = $('#genreFilter').value;
    if (genre !== 'all') {
      list = list.filter((a) => {
        const gs = Array.isArray(a.genres) ? a.genres : String(a.genres || '').split(',').map((s) => s.trim()).filter(Boolean);
        return gs.some((g) => String(g).toLowerCase() === String(genre).toLowerCase());
      });
    }
    // Lọc theo tag
    const tagFilter = $('#tagFilter').value;
    if (tagFilter !== 'all') {
      list = list.filter((a) => {
        const tags = Array.isArray(a.tags) ? a.tags : [];
        return tags.some((t) => t && String(t.name || '').toLowerCase() === String(tagFilter).toLowerCase());
      });
    }
    // Lọc theo trạng thái xem của tôi (Đã xem / Đang xem / Muốn xem / Chưa xem)
    const myStatus = $('#myStatusFilter').value;
    if (myStatus !== 'all') {
      list = list.filter((a) => myStatusMeta(a.my_status).label === myStatus);
    }
    // Lọc theo mùa phát hành (Xuân / Hạ / Thu / Đông)
    const season = $('#seasonFilter').value;
    if (season !== 'all') {
      list = list.filter((a) => seasonKey(a.season) === season);
    }
    // Lọc theo năm phát hành
    const year = $('#yearFilter').value;
    if (year !== 'all') {
      list = list.filter((a) => String(a.year || '') === year);
    }
    // Lọc theo từ khóa (tên, studio, thể loại)
    if (search) {
      list = list.filter((a) => {
        const genres = Array.isArray(a.genres) ? a.genres.join(' ') : String(a.genres || '');
        const tagNames = (Array.isArray(a.tags) ? a.tags : []).map((t) => t && t.name || '').join(' ');
        const haystack = [
          a.title, a.title_romaji, a.title_native,
          (a.title_synonyms || []).join(' '),
          a.studio, (a.producers || []).join(' '),
          a.season, a.year, a.source, a.hashtag,
          genres, tagNames, (a.seiyuu || []).map((s) => s.name).join(' ')
        ].filter(Boolean).join(' ').toLowerCase();
        return haystack.includes(search);
      });
    }
    // Nút "Now" — lọc anime của MÙA HIỆN TẠI theo thời gian bấm (season + năm hiện tại).
    // Lọc RIÊNG, không đụng tới #seasonFilter / #yearFilter để chọn lọc tay của người dùng
    // khác không bị ghi đè.
    // Hiển thị: tất cả anime của mùa hiện tại + anime của mùa trước nếu vẫn đang chiếu.
    if (State.seasonNow) {
      const info = nowSeasonInfo();
      list = list.filter((a) => {
        const s = seasonKey(a.season);
        const y = Number(a.year);
        // Mùa hiện tại: hiển thị tất cả anime của mùa này
        if (s === info.season && y === info.year) return true;
        // Mùa trước: chỉ hiển thị anime vẫn đang chiếu (chưa hoàn thành)
        if (s === info.prevSeason && y === info.prevYear &&
          (a.status === 'Đang chiếu' || a.status === 'RELEASING')) return true;
        return false;
      });
    }
    // Sắp xếp — theo mode trong State (đồng bộ với select #sortFilter)
    const mode = State.animeSortMode;
    // Sort tăng dần theo tiêu chí, sau đó đảo list nếu chiều mong muốn là giảm dần
    if (mode === 'myRating') {
      // Điểm ♥ của tôi (my_rating) — bằng điểm thì cộng đồng (rating) rồi tên A-Z lên trước
      list.sort((a, b) => (Number(a.my_rating) || 0) - (Number(b.my_rating) || 0)
        || (Number(a.rating) || 0) - (Number(b.rating) || 0)
        || String(cardDisplayTitle(a) || '').localeCompare(String(cardDisplayTitle(b) || ''), 'vi'));
    } else if (mode === 'rating') {
      list.sort((a, b) => (Number(a.rating) || 0) - (Number(b.rating) || 0));
    } else if (mode === 'release') {
      // Phát hành: NGÀY PHÁT HÀNH ĐẦU TIÊN (start_date) mới nhất lên trước.
      // Trước đây chỉ so sánh `year` nên anime cùng năm bị xếp bừa/bằng tiêu đề,
      // và anime thiếu `year` bị đẩy xuống đáy. Nay dùng ngày thật → chính xác tới ngày.
      list.sort((a, b) => releaseStamp(a) - releaseStamp(b)
        || String(cardDisplayTitle(a) || '').localeCompare(String(cardDisplayTitle(b) || ''), 'vi'));
    } else if (mode === 'title') {
      // Sắp Tên A-Z theo TÊN ĐANG NHÌN THẤY (cardDisplayTitle): ở chế độ Romaji thì
      // sắp theo romaji, mặc định English thì sắp theo title — nhất quán với mắt thấy.
      // Hòa nhau (anime thiếu romaji / 2 tên giống nhau) thì so tiếp title gốc rồi romaji.
      list.sort((a, b) => String(cardDisplayTitle(a) || '').localeCompare(String(cardDisplayTitle(b) || ''), 'vi')
        || String(a.title || '').localeCompare(String(b.title || ''), 'vi')
        || String(a.title_romaji || '').localeCompare(String(b.title_romaji || ''), 'vi'));
    } else { // recent — mới thêm VỪA mới cập nhật (trạng thái xem, điểm ♥, sửa thông tin…)
      // Mốc thời gian = thời điểm "động" nhất của anime = max(created_at, updated_at).
      // Nhờ vậy vừa thêm anime mới, vừa vừa bấm 🌸/♥ hay sửa thông tin đều lên đầu danh sách.
      // (DB có trigger trg_animes_updated_at tự set updated_at = now() mỗi lần UPDATE.)
      list.sort((a, b) => recentStamp(a) - recentStamp(b));
    }
    if (State.animeSortDir === 'desc') list.reverse();
    updateSortDirBtn();

    if (list.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      renderAnimePagination(0);
      return;
    }
    empty.classList.add('hidden');
    // Phân trang: desktop ngang = cột × hàng (tự đếm theo chiều cao → vừa màn hình);
    // mobile/màn dọc = cố định 10 anime/trang (cho phép cuộn). Mỗi trang luôn đủ hàng.
    const perPage = getAnimePerPage();
    State.animeLastPerPage = perPage;
    const totalPages = Math.max(1, Math.ceil(list.length / perPage));
    // Kẹp trang vào khoảng hợp lệ (xoá/lọc làm giảm dữ liệu thì không đứng ở trang rỗng)
    const page = Math.min(Math.max(1, State.animePage), totalPages);
    State.animePage = page;
    const start = (page - 1) * perPage;
    const visible = list.slice(start, start + perPage);
    // quiet = true: tắt animation cardIn — GIỮ class .no-anim cho tới lần render
    // non-quiet KẾ TIẾP. Trước đây gỡ class bằng setTimeout 600ms → đổi animation-name
    // none→cardIn làm cardIn KHỞI ĐỘNG LẠI → cả lưới nhấp nháy ~1s sau khi chuyển list.
    // Render non-quiet gỡ class TRƯỚC khi thay innerHTML (cùng task, chưa paint) → an toàn.
    if (quiet) {
      grid.classList.add('no-anim');
    } else {
      grid.classList.remove('no-anim');
    }
    grid.innerHTML = visible.map((a) => animeCardHTML(a)).join('');
    renderAnimePagination(totalPages);
    // Desktop ngang: đối chiếu chiều cao card thật → chỉnh số hàng vừa màn hình nếu cần
    syncAnimeRows(quiet);
    // Preload ảnh poster của ±2 trang kề (nếu chưa từng load) để bấm chuyển trang
    // thấy ảnh ngay — ví dụ đang ở trang 1 thì nạp sẵn trang 2+3, ở trang 5 thì
    // nạp sẵn 3,4,6,7. Dữ liệu đã có sẵn trong `list` nên chỉ tốn băng thông ảnh.
    preloadAnimePages(list, perPage, page, totalPages);
  }

  // Cache URL poster đã preload để không nạp trùng khi đảo qua lại giữa các trang.
  const _preloadedPosters = new Set();
  function preloadAnimePages(list, perPage, page, totalPages) {
    try {
      const targets = [];
      [-2, -1, 1, 2].forEach((off) => {
        const p = page + off;
        if (p >= 1 && p <= totalPages) targets.push(p);
      });
      if (!targets.length) return;
      const batch = [];
      targets.forEach((p) => {
        const s = (p - 1) * perPage;
        list.slice(s, s + perPage).forEach((a) => {
          const u = a && a.poster_url;
          if (u && !_preloadedPosters.has(u) && batch.indexOf(u) === -1) batch.push(u);
        });
      });
      if (!batch.length) return;
      // Chặn burst: mỗi lần render tối đa ~48 ảnh; dồn vào lúc rảnh để không
      // giật frame render chính.
      const capped = batch.slice(0, 48);
      capped.forEach((u) => _preloadedPosters.add(u));
      // Chống phình Set khi duyệt web lâu (poster URL ổn định nên hiếm khi đầy).
      if (_preloadedPosters.size > 1500) _preloadedPosters.clear();
      const kick = () => {
        capped.forEach((u) => {
          try { const im = new Image(); if ('decoding' in im) im.decoding = 'async'; im.src = u; } catch (_e) { /* ignore */ }
        });
      };
      if (window.requestIdleCallback) window.requestIdleCallback(kick, { timeout: 1500 });
      else setTimeout(kick, 120);
    } catch (_e) { /* ignore */ }
  }

  // Desktop màn ngang? (≥900px + landscape) — điều kiện áp "vừa chiều cao màn hình"
  function isDesktopLandscape() {
    return !!(window.matchMedia && window.matchMedia('(min-width: 900px) and (orientation: landscape)').matches);
  }

  // Số cột hiện tại của lưới — đọc trực tiếp số track đã resolve của repeat(auto-fill, ...)
  // qua computed style → đúng ở MỌI độ rộng màn hình (kể cả vùng 1000–1200px mà hard-code
  // breakpoint CSS + JS dễ lệch nhau làm tràn hàng).
  function getAnimeCols() {
    const grid = $('#animeGrid');
    let cols = 0;
    if (grid) {
      const tpls = String(getComputedStyle(grid).gridTemplateColumns || '').trim();
      if (tpls && tpls !== 'none' && tpls.indexOf('px') !== -1) cols = tpls.split(/\s+/).length;
    }
    return cols;
  }

  // Chiều cao 1 hàng card (px): đo card trong DOM nếu có, không thì dùng lần đo trước,
  // chưa từng đo được thì ước lượng từ bề rộng card × tỷ lệ poster (3:4.2) + phần meta.
  function getAnimeRowH() {
    const grid = $('#animeGrid');
    if (!grid) return 0;
    const gap = parseFloat(getComputedStyle(grid).rowGap) || 14;
    const card = grid.querySelector('.anime-card');
    if (card) {
      const h = card.getBoundingClientRect().height;
      if (h > 0) { State.animeRowH = h + gap; return State.animeRowH; }
    }
    if (State.animeRowH > 0) return State.animeRowH;
    const cols = getAnimeCols();
    const gridW = grid.clientWidth || 0;
    if (cols > 0 && gridW > 0) {
      const colGap = parseFloat(getComputedStyle(grid).columnGap) || gap;
      const cardW = (gridW - (cols - 1) * colGap) / cols;
      return cardW * (4.2 / 3) + 90 + gap; // poster 3:4.2 + ~90px (padding + tiêu đề 2 dòng + meta)
    }
    return 0;
  }

  // Số hàng/trang: desktop màn ngang → đếm số hàng vừa chiều cao khả dụng của viewport
  // (header + filter bar nằm trên lưới, tính qua vị trí top của lưới theo document);
  // mobile/màn dọc → cố định 2 hàng như cũ.
  function getAnimeRowsPerPage() {
    const fallback = State.animeRowsPerPage || 2;
    if (!isDesktopLandscape()) { State.animeRowsUsed = fallback; return fallback; }
    const rowH = getAnimeRowH();
    if (rowH <= 0) { State.animeRowsUsed = fallback; return fallback; }
    const grid = $('#animeGrid');
    const rect = grid.getBoundingClientRect();
    const docTop = rect.top + (window.scrollY || window.pageYOffset || 0);
    const PAGINATION_RESERVE = 48; // chừa chỗ thanh phân trang pill nổi đáy (cao ~40px + lệch sticky 8px)
    const available = window.innerHeight - docTop - PAGINATION_RESERVE - 8;
    const rows = available <= rowH ? 1 : Math.min(4, Math.max(1, Math.floor(available / rowH)));
    State.animeRowsUsed = rows;
    return rows;
  }

  // Số anime mỗi trang:
  //  - Desktop màn ngang: cột × hàng (hàng tự đếm theo chiều cao màn hình → vừa 1 màn)
  //  - Mobile/màn dọc: ~10 anime/trang, LÀM TRÒN theo số cột để mỗi trang luôn đủ hàng đều
  //    (2 cột → 10 · 3 cột → 9 · 4 cột → 12 · 5 cột → 10) — cho phép cuộn, không ép vừa màn hình
  // Ghi nhớ lần đo gần nhất (lưới bị ẩn khi ở tab khác → không đo được, dùng fallback).
  function getAnimePerPage() {
    if (!isDesktopLandscape()) {
      State.animeRowsUsed = 0;
      const cols = getAnimeCols();
      if (cols > 0) {
        State.animePerPage = Math.max(cols, Math.round(10 / cols) * cols);
      } else {
        State.animePerPage = State.animeMobilePerPage || 10;
      }
      return State.animePerPage;
    }
    const cols = getAnimeCols();
    if (cols > 0) State.animePerPage = cols * getAnimeRowsPerPage();
    return State.animePerPage || 10;
  }

  // Sau khi render: đối chiếu chiều cao card thật với số hàng đang dùng — nếu khác
  // (thường ở lần đầu vẽ khi chưa có card để đo) → render lại đúng 1 lần, chống vòng lặp.
  let _animeRowsSyncing = false;
  function syncAnimeRows(quiet) {
    if (_animeRowsSyncing) return;
    if (!isDesktopLandscape()) return;
    const grid = $('#animeGrid');
    const card = grid && grid.querySelector('.anime-card');
    if (!card) return;
    const gap = parseFloat(getComputedStyle(grid).rowGap) || 14;
    const h = card.getBoundingClientRect().height;
    if (!(h > 0)) return;
    State.animeRowH = h + gap;
    const rect = grid.getBoundingClientRect();
    const docTop = rect.top + (window.scrollY || window.pageYOffset || 0);
    const available = window.innerHeight - docTop - 36 - 8;
    const rowsFit = available <= State.animeRowH ? 1 : Math.min(4, Math.max(1, Math.floor(available / State.animeRowH)));
    if (rowsFit !== State.animeRowsUsed) {
      _animeRowsSyncing = true;
      try { renderAnimeGrid(quiet); } finally { _animeRowsSyncing = false; }
    }
  }

  // Dãy số trang quanh trang hiện tại — KHÔNG dùng dấu …: chỉ 1 trang liền kề mỗi bên
  // (trước = {1, cur−1}, sau = {cur+1, trang cuối}); trang 1 & cuối render nhỏ/mờ (class edge).
  // Dùng chung cho lưới anime + bình luận.
  function buildPagerPages(page, total) {
    const uniq = (list) => [...new Set(list)]
      .filter((p) => p >= 1 && p <= total && p !== page)
      .sort((a, b) => a - b);
    return {
      before: uniq([1, page - 1]),
      after: uniq([page + 1, total])
    };
  }

  // Thanh phân trang anime — cụm ‹ trang hiện tại › cố định giữa thanh, số trang 2 bên
  function renderAnimePagination(totalPages) {
    const wrap = $('#animePagination');
    if (!wrap) return;
    if (!totalPages || totalPages <= 1) {
      wrap.innerHTML = '';
      wrap.classList.add('hidden');
      return;
    }
    const page = State.animePage;
    const seq = buildPagerPages(page, totalPages);
    // Trang 1 & trang cuối → thêm class edge (cỡ nhỏ, màu mờ) để phân biệt thay cho dấu …
    const numBtn = (p) => '<button type="button" class="anime-page-btn' + (p === 1 || p === totalPages ? ' edge' : '') + '" data-apage="' + p + '">' + p + '</button>';
    const cell = (arr) => arr.map(numBtn).join('');
    const atStart = page <= 1;
    const atEnd = page >= totalPages;
    wrap.innerHTML =
      // Trước: dồn về bên phải (sát cụm); sau: dàn từ bên trái (sát cụm) — 2 cột chia đều
      // nên cụm ‹ input › luôn cùng 1 tọa độ giữa thanh dù dãy số đổi độ rộng.
      '<div class="anime-page-before">' + cell(seq.before) + '</div>' +
      '<div class="anime-page-cluster">' +
        '<button type="button" class="anime-page-btn anime-page-arrow' + (atStart ? ' disabled' : '') + '" data-apage="' + (page - 1) + '" title="Trang trước" ' + (atStart ? 'disabled ' : '') + '>‹</button>' +
        // Trang hiện tại = ô nhập luôn: bấm vào gõ số rồi Enter để nhảy thẳng (không nút riêng, không nhãn)
        '<input type="number" class="anime-page-input" inputmode="numeric" min="1" max="' + totalPages + '" value="' + page + '" data-total="' + totalPages + '" title="Trang hiện tại — gõ số trang rồi bấm Enter để chuyển" aria-label="Trang hiện tại — gõ số trang rồi bấm Enter để chuyển" />' +
        '<button type="button" class="anime-page-btn anime-page-arrow' + (atEnd ? ' disabled' : '') + '" data-apage="' + (page + 1) + '" title="Trang sau" ' + (atEnd ? 'disabled ' : '') + '>›</button>' +
      '</div>' +
      '<div class="anime-page-after">' + cell(seq.after) + '</div>';
    wrap.classList.remove('hidden');
  }

  // Đổi bộ lọc/tìm kiếm/sắp xếp → quay về trang 1 rồi render lại lưới.
  // quiet: refine KHÔNG phát lại cardIn — gõ search debounce là refresh at-place,
  // chạy animation làm cả lưới chớp sau mỗi lần ngừng gõ (mở trang/chuyển trang mới
  // giữ animation — các chỗ đó gọi renderAnimeGrid() không quiet).
  function resetAnimePageAndRender() {
    State.animePage = 1;
    renderAnimeGrid(true);
  }

  // Cập nhật mũi tên chiều sắp xếp trên nút đảo chiều (▼ giảm dần / ▲ tăng dần)
  function updateSortDirBtn() {
    const b = $('#sortDirBtn');
    if (b) b.textContent = State.animeSortDir === 'desc' ? '▼' : '▲';
  }

  // Ô dropdown chung (#sortFilter): đo chữ option đang chọn rồi set width inline cho bám sát.
  // (Ô không icon mũi tên — chữ bám sát nội dung; CSS padding-right chỉ 10px nên phải đo.)
  function fitSortFilter() {
    try {
      const srt = $('#sortFilter');
      if (!srt) return;
      const opt = srt.options[srt.selectedIndex];
      const label = opt ? opt.textContent : '';
      const cs = getComputedStyle(srt);
      const probe = document.createElement('canvas').getContext('2d');
      // Canvas font KHÔNG hiểu "13px/1.35 family" → chỉ dùng "weight size family".
      probe.font = [cs.fontStyle, cs.fontVariant, cs.fontWeight, cs.fontSize, cs.fontFamily]
        .filter(Boolean).join(' ');
      const textW = Math.ceil(probe.measureText(label).width);
      const padL = parseFloat(cs.paddingLeft) || 0;
      const padR = parseFloat(cs.paddingRight) || 10;
      const bord = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
      srt.style.width = Math.ceil(textW + padL + padR + bord + 2) + 'px';
    } catch (_e) { /* ignore */ }
  }

  // Đồng bộ ô dropdown chung theo #myStatusFilter: đang lọc trạng thái xem thì hiện
  // "Đã xem / Đang xem / Muốn xem / Chưa xem" (không icon), không lọc thì hiện đúng chế độ
  // sắp xếp trong State. Gọi sau mọi chỗ đổi Trạng thái trong panel nâng cao / reset / khởi tạo.
  function syncSortFilterUI() {
    try {
      const srt = $('#sortFilter');
      if (!srt) return;
      const mSf0 = $('#myStatusFilter');
      const cur = mSf0 ? mSf0.value : 'all';
      const want = (cur && cur !== 'all') ? ('st:' + cur) : State.animeSortMode;
      if (srt.value !== want) srt.value = want;
      fitSortFilter();
    } catch (_e) { /* ignore */ }
  }

  // Xoá toàn bộ bộ lọc + sắp xếp tab Anime về mặc định (Gần đây / giảm dần)
  // skipRender === true: chỉ xoá giá trị, KHÔNG render lẻ (caller tự render 1 lần
  // sau — dùng khi sắp chuyển list để tránh render thừa 2 lần liên tiếp).
  function resetAnimeFilters(skipRender) {
    const as = $('#animeSearch');    if (as) as.value = '';
    const gFil = $('#genreFilter');  if (gFil) gFil.value = 'all';
    const tFil = $('#tagFilter');    if (tFil) tFil.value = 'all';
    const mSf = $('#myStatusFilter'); if (mSf) mSf.value = 'all';
    const stf = $('#statusFilter');  if (stf) stf.value = 'all';
    const sFil = $('#seasonFilter'); if (sFil) sFil.value = 'all';
    const yFil = $('#yearFilter');   if (yFil) yFil.value = 'all';
    const srt = $('#sortFilter');    if (srt) srt.value = 'recent';
    State.animeSortMode = 'recent';
    State.animeSortDir = 'desc';
    State.animePage = 1;
    // ✕ "Xoá toàn bộ bộ lọc" = bỏ cả lọc "Now"
    State.seasonNow = false;
    try { localStorage.setItem(SEASON_NOW_KEY, '0'); } catch (_e) { /* ignore */ }
    renderSeasonNowBtn();
    syncSeasonNowURL();
    updateSortDirBtn();
    updateFilterBadge();
    syncSortFilterUI();
    if (skipRender === true) return;
    renderAnimeGrid();
  }

  // Đếm số bộ lọc nâng cao đang bật (khác "all") để hiện badge trên nút 🔽
  function updateFilterBadge() {
    let count = 0;
    ['genreFilter', 'tagFilter', 'myStatusFilter', 'statusFilter', 'seasonFilter', 'yearFilter'].forEach((id) => {
      const el = $(id);
      if (el && el.value !== 'all') count++;
    });
    const badge = $('#filterBadge');
    if (badge) {
      badge.textContent = count;
      badge.classList.toggle('hidden', count === 0);
    }
  }

  // Mùa hiện tại (spring/summer/fall/winter) theo tháng HIỆN TẠI của máy người dùng.
  // Chuẩn anime: 10-12 → Thu · 1-3 → Đông · 4-6 → Xuân · 7-9 → Hạ.
  function nowSeasonKey() {
    const m = new Date().getMonth() + 1;
    if (m >= 4 && m <= 6) return 'spring';
    if (m >= 7 && m <= 9) return 'summer';
    if (m >= 10 && m <= 12) return 'fall';
    return 'winter'; // 1, 2, 3
  }

  // Trả về mùa hiện tại + mùa trước (để nút Now có thể gom anime cũ vẫn đang chiếu).
  function nowSeasonInfo() {
    const d = new Date();
    const m = d.getMonth() + 1;
    const y = d.getFullYear();
    let season, year, prevSeason, prevYear;
    if (m >= 1 && m <= 3) { season = 'winter'; year = y; prevSeason = 'fall'; prevYear = y - 1; }
    else if (m >= 4 && m <= 6) { season = 'spring'; year = y; prevSeason = 'winter'; prevYear = y; }
    else if (m >= 7 && m <= 9) { season = 'summer'; year = y; prevSeason = 'spring'; prevYear = y; }
    else { season = 'fall'; year = y; prevSeason = 'summer'; prevYear = y; }
    return { season, year, prevSeason, prevYear };
  }

  // Đồng bộ giao diện nút "Now" (viền sáng + aria-pressed) theo State.seasonNow
  function renderSeasonNowBtn() {
    const btn = $('#seasonNowBtn');
    if (!btn) return;
    const on = !!State.seasonNow;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on
      ? 'Đang lọc anime MÙA HIỆN TẠI — bấm lại để bỏ lọc'
      : 'Lọc anime MÙA HIỆN TẠI (theo thời gian bấm) — bấm để bật';
  }

  // Chuẩn hoá tên mùa từ dữ liệu về khoá chuẩn spring/summer/fall/winter
  function seasonKey(v) {
    v = String(v || '').trim().toLowerCase();
    if (/^(spring|xuan|mùa xuân|m\.xuân)$/.test(v)) return 'spring';
    if (/^(summer|ha|hạ|mùa hạ|m\.hạ)$/.test(v)) return 'summer';
    if (/^(fall|autumn|thu|mùa thu|m\.thu)$/.test(v)) return 'fall';
    if (/^(winter|dong|đông|mùa đông|m\.đông)$/.test(v)) return 'winter';
    return v;
  }

  // Icon mùa cho nút trạng thái trên card: Xuân 🌸 · Hạ 🌻 · Thu 🍁 · Đông ❄️.
  // Không rõ mùa → giữ 🌸 cho quen mắt.
  function seasonIcon(v) {
    const k = seasonKey(v);
    if (k === 'spring') return '🌸';
    if (k === 'summer') return '🌻';
    if (k === 'fall') return '🍁';
    if (k === 'winter') return '❄️';
    return '🌸';
  }

  // Đổ danh sách năm vào select lọc Năm — tự liệt kê các năm đã lưu (năm mới nhất trước)
  function syncYearFilter() {
    const sel = $('#yearFilter');
    if (!sel) return;
    const years = Array.from(new Set(State.animes.map((a) => a.year).filter(Boolean)))
      .sort((a, b) => b - a);
    const sig = years.join('|');
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    const cur = sel.value;
    sel.innerHTML =
      '<option value="all">Năm</option>' +
      years.map((y) => '<option value="' + y + '">' + y + '</option>').join('');
    if (cur !== 'all' && years.includes(Number(cur))) sel.value = cur;
    else sel.value = 'all';
  }

  // Helper: hiện/ẩn nút "Xem thêm" và cập nhật số còn lại
  function updateLoadMore(wrapSel, remaining) {
    const wrap = $(wrapSel);
    if (!wrap) return;
    if (remaining > 0) {
      wrap.classList.remove('hidden');
      const btn = wrap.querySelector('.load-more-btn');
      if (btn) {
        const base = btn.dataset.label || 'Xem thêm ▼';
        btn.textContent = base + ' (' + remaining + ' còn)';
      }
    } else {
      wrap.classList.add('hidden');
    }
  }

  // Gộp3 hàm đổ option lọc (thể loại/tag/năm): chỉ dựng lại khi DỮ LIỆU State.animes
  // đổi (con dấu length + updated_at mới nhất) — renderAnimeGrid chạy mỗi keystroke/
  // đổi bộ lọc, tránh iterate + sort toàn bộ genres/tags/năm vô ích khi options giữ nguyên.
  // (Mỗi hàm con bên dưới còn1 lớp sig chống rewrite innerHTML —2 lớp complementary.)
  function syncFilterOptions() {
    const stamp = (State.animes ? State.animes.length : 0) + '|' + computeMaxUpdated(State.animes);
    if (State._filterOptsStamp === stamp) return;
    State._filterOptsStamp = stamp;
    syncGenreFilter();
    syncTagFilter();
    syncYearFilter();
  }

  // Đổ danh sách thể loại vào select lọc — tự động liệt kê mọi thể loại đã lưu
  function syncGenreFilter() {
    const sel = $('#genreFilter');
    if (!sel) return;
    const set = new Set();
    State.animes.forEach((a) => {
      const gs = Array.isArray(a.genres) ? a.genres : String(a.genres || '').split(',').map((s) => s.trim()).filter(Boolean);
      gs.forEach((g) => { const v = String(g || '').trim(); if (v) set.add(v); });
    });
    const genres = Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
    const sig = genres.join('|');
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    const cur = sel.value;
    sel.innerHTML =
      '<option value="all">Thể loại</option>' +
      genres.map((g) => '<option value="' + esc(g) + '">' + esc(g) + '</option>').join('');
    if (cur !== 'all' && genres.includes(cur)) sel.value = cur;
    else sel.value = 'all';
  }

  // Đổ danh sách tag vào select lọc Tag — tự động liệt kê mọi tag đã lưu (không hiện tag spoiler)
  function syncTagFilter() {
    const sel = $('#tagFilter');
    if (!sel) return;
    const set = new Set();
    State.animes.forEach((a) => {
      const tags = Array.isArray(a.tags) ? a.tags : [];
      tags.forEach((t) => {
        if (t && t.spoiler) return;
        const v = String(t && t.name || '').trim();
        if (v) set.add(v);
      });
    });
    const tagNames = Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
    const sig = tagNames.join('|');
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    const cur = sel.value;
    sel.innerHTML =
      '<option value="all">Tag</option>' +
      tagNames.map((t) => '<option value="' + esc(t) + '">' + esc(t) + '</option>').join('');
    if (cur !== 'all' && tagNames.includes(cur)) sel.value = cur;
    else sel.value = 'all';
  }

  // Helper: metadata cho trạng thái xem cá nhân (của chủ web)
  function myStatusMeta(s) {
    s = String(s || '').trim();
    if (/đã xem|xem r/i.test(s)) return { label: 'Đã xem', icon: '✅', cls: 'my-watched' };
    if (/đang xem|đang/i.test(s)) return { label: 'Đang xem', icon: '⏳', cls: 'my-watching' };
    if (/ý định|định xem|muốn xem|dự định/i.test(s)) return { label: 'Muốn xem', icon: '➕', cls: 'my-planned' };
    return { label: 'Chưa xem', icon: '⬜', cls: 'my-unwatched' };
  }

  // Helper: quãng ngày phát hành "2013-04-07 → 2013-09-29" (bỏ → nếu trùng/thiếu)
  function formatDateRange(start, end) {
    const s = String(start || '').trim();
    const e = String(end || '').trim();
    if (!s) return e;
    if (!e || e === s) return s;
    return s + ' → ' + e;
  }

  // Text badge trạng thái xem trên card — dùng CHUNG cho lúc render lần đầu
  // và lúc cập nhật tại chỗ, nên hai nơi luôn khớp, không lệch chữ.
  function myStatusBadgeText(a) {
    const mySt = myStatusMeta(a.my_status);
    const totalEp = Number(a.total_episodes) || 0;
    const wCount = (Array.isArray(a.watch_dates) ? a.watch_dates.filter(Boolean) : []).length;
    if (mySt.cls === 'my-watching') {
      const we = Number(a.watched_episodes) || 0;
      return '🔥 Đang xem' + ((we > 0 || totalEp > 0) ? ' ' + we + '/' + (totalEp || '?') + ' tập' : '');
    }
    if (mySt.cls === 'my-watched') return '✅ Đã xem' + (wCount > 0 ? ' · ' + wCount + ' lần' : '');
    if (mySt.cls === 'my-planned') return '➕ Muốn xem';
    return '⬜ Chưa xem';
  }

  // Cập nhật tại chỗ (in-place) đúng THẺ anime vừa bấm 🌸 / ♥ thay vì vẽ lại cả lưới.
  // Chỉ sửa 2 mảng nhỏ (badge trạng thái + nút ♥) nên KHÔNG chạy lại animation cardIn,
  // không reload ảnh poster → danh sách không bị "chớp" nhấp nháy.
  // Trả về false nếu không thể sửa tại chỗ (thẻ không có trong trang hiện tại) → caller vẽ lại.
  function patchAnimeCardMeta(animeId) {
    const grid = $('#animeGrid');
    if (!grid) return false;
    const card = grid.querySelector('.anime-card[data-id="' + String(animeId) + '"]');
    if (!card) return false;
    const a = findGridAnime(animeId);
    if (!a) return false;
    // Đọc state qua CÙNG nguồn với animeCardHTML (myViewOf) → patch khớp hệt
    // render lại (member: state riêng của mình; admin: state xem được).
    const mine = myViewOf(a);
    const view = Object.assign({}, a, mine);

    const badge = card.querySelector('.card-status-badge');
    if (badge) {
      badge.className = 'card-status-badge ' + myStatusMeta(mine.my_status).cls;
      badge.textContent = myStatusBadgeText(view);
    }
    const heart = card.querySelector('.card-heart-btn');
    if (heart) {
      const v = Math.round(Number(mine.my_rating) || 0);
      heart.textContent = '♥' + (v > 0 ? ' ' + v : '');
    }
    return true;
  }

  // ── Lọc "tên khác" (synonyms) — bỏ bản dịch Nga / Thái / Indonesia ──
  // AniList trả về cả tên tiếng Nga (Cyrillic), tiếng Thái và bản Indonesia trong
  // `synonyms`; các bản dịch này không có ích với web tiếng Việt và gây rối.
  // Cố tình KHÔNG đưa các từ cực ngắn / trùng tiếng Anh vào danh sách
  // (di, ke, dan, ini, itu, the, of, and, a, to…) vì dễ khớp nhầm với tên EN.
  const _INDO_WORDS = new Set([
    // từ chức năng — chỉ xuất hiện trong tiếng Indo, không có trong tên EN/romaji
    'yang', 'untuk', 'dengan', 'dari', 'pada', 'adalah', 'akan', 'tidak',
    'bisa', 'telah', 'sudah', 'belum', 'jika', 'karena', 'sebagai',
    'hanya', 'lebih', 'cukup', 'harus', 'boleh', 'ingin', 'kita',
    'kamu', 'mereka', 'kalian', 'dunia', 'hidup',
    // danh từ đặc trưng tiếng Indo
    'perang', 'pertarungan', 'petualangan', 'perjalanan', 'kisah', 'cerita',
    'rahasia', 'saudara', 'sekolah', 'negara', 'anak', 'kakak', 'hati',
    'mata', 'tenaga', 'semangat', 'pertemanan', 'harapan', 'bahaya',
    'kekasih', 'istri', 'suami', 'ayahanda', 'kota', 'desa', 'kerajaan',
    'pahlawan', 'ajaib', 'penjara', 'petualang', 'mimpi'
  ]);
  function isForeignAltTitle(s) {
    const t = String(s || '').trim();
    if (!t) return true;
    // Bảng chữ Nga (Cyrillic) + bảng chữ Thái → chắc chắn là bản dịch ngoài
    if (/[\u0400-\u04FF]/.test(t)) return true;   // Cyrillic
    if (/[\u0E00-\u0E7F]/.test(t)) return true;   // Thai
    // Tiếng Indonesia dùng bảng chữ Latin nên phải đoán qua từ khoá.
    // So khớp theo ranh giới từ (không để "di" khớp trong "Studio") và
    // cần ≥ 2 từ khoá KHÁC NHAU mới loại → tránh loại nhầm tên EN/romaji.
    const words = t.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    let hit = 0;
    for (const w of words) {
      if (_INDO_WORDS.has(w)) { hit++; if (hit >= 2) return true; }
    }
    return false;
  }
  function cleanAltTitles(list) {
    return (Array.isArray(list) ? list : [])
      .filter((s) => s && !isForeignAltTitle(s));
  }

  function animeCardHTML(a) {
    const rating = Number(a.rating) || 0;
    // Điểm/trạng thái HIỂN THỊ: ưu tiên state RIÊNG của mình (đã login),
    // fallback cột chung (trang mặc định/khách).
    const mine = myViewOf(a);
    const mySt = myStatusMeta(mine.my_status);
    const myRating = Math.round(Number(mine.my_rating) || 0);
    const totalEp = Number(a.total_episodes) || 0;
    // Tên chính ngoài card theo chế độ English ⇄ Romaji; title EN gốc giữ trong
    // tooltip + alt ảnh để hover vẫn thấy tên cũ (không tăng chiều cao card).
    const dispTitle = cardDisplayTitle(a) || '';
    const img = a.poster_url
      ? '<img src="' + esc(a.poster_url) + '" alt="' + esc(dispTitle) + '" loading="lazy" data-title="' + esc(a.title) + '" onerror="window.__posterFallback(this, this.dataset.title)" />'
      : posterFallback(a);

    // Nút mùa (góc trên-phải) mở menu trạng thái — LUÔN hiển thị để sửa trạng thái nhanh + badge trạng thái (góc dưới-phải).
    // Icon theo mùa của anime: Xuân 🌸 · Hạ 🌻 · Thu 🍁 · Đông ❄️ (không rõ mùa → 🌸).
    // Badge text phải dùng CÙNG nguồn với badge class (mine) — trước đây lấy
    // cột chung của record → member hiện chữ trạng thái của ADMIN (lệch màu badge).
    const badgeText = myStatusBadgeText(Object.assign({}, a, mine));
    const statusUI =
      '<button type="button" class="card-sakura" data-quick="menu" title="Đặt trạng thái xem">' + seasonIcon(a.season) + '</button>' +
      '<span class="card-status-badge ' + mySt.cls + '">' + esc(badgeText) + '</span>';

    // Meta: ★ điểm cộng đồng (AniDB) | nút điểm của tôi (bấm để mở popup chấm ♥; hiển thị trái tim trước, số sau) | tổng số tập đã phát hành
    const metaRight =
      '<span class="card-meta-right">' +
        '<button type="button" class="card-heart-btn" data-heart-menu="1" title="Điểm của tôi — bấm để chấm ♥">♥' + (myRating > 0 ? ' ' + myRating : '') + '</button>' +
        '<span class="card-progress">' + (totalEp ? totalEp + '/' + totalEp : '?/?') + '</span>' +
      '</span>';

    return (
      '<article class="anime-card" data-id="' + esc(a.id) + '" role="button" tabindex="0" aria-label="Xem chi tiết ' + esc(dispTitle) + '" title="' + esc(a.title || '') + '">' +
        '<div class="card-poster">' + img +
          '<span class="card-status ' + statusClass(a.status) + '">' + esc(a.status || '') + '</span>' +
          statusUI +
        '</div>' +
        '<div class="card-body">' +
          '<h3 class="card-title">' + esc(dispTitle) + '</h3>' +
          '<div class="card-meta">' +
            '<span class="card-rating">★ ' + rating.toFixed(1) + '</span>' +
            metaRight +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  /* ──────────────────────────────────────────────────────
     9. RENDER SONG LIST
     ────────────────────────────────────────────────────── */
  function renderSongList() {
    const list = $('#songList');
    const empty = $('#songEmpty');
    const count = $('#songCount');
    if (!list || !empty || !count) return; // Danh sách phát đã bị gỡ khỏi giao diện
    count.textContent = State.songs.length + ' bài';
    if (State.songs.length === 0) {
      list.innerHTML = '';
      empty.classList.remove('hidden');
      updateLoadMore('#songLoadMoreWrap', 0);
      return;
    }
    empty.classList.add('hidden');
    const visible = State.songs.slice(0, State.songVisible);
    list.innerHTML = visible.map((s) => {
      const hasSub = !!matchSubtitleFor(s);
      const thumb = s.cover_url
        ? '<div class="song-thumb"><img src="' + esc(s.cover_url) + '" alt="" loading="lazy" onerror="this.remove()" /></div>'
        : '<div class="song-thumb">🎜</div>';
      return (
        '<div class="song-item' + (State.currentSong && State.currentSong.id === s.id ? ' active' : '') + '" data-id="' + esc(s.id) + '" tabindex="0" role="button">' +
          thumb +
          '<div class="song-info">' +
            '<p class="song-title">' + esc(s.title || 'Không tên') + '</p>' +
            '<p class="song-sub">' + esc([s.artist, s.anime].filter(Boolean).join(' · ') || '—') + '</p>' +
          '</div>' +
          '<span class="song-badge ' + (hasSub ? 'song-has-sub' : '') + '">' + (hasSub ? '💬 .ass' : esc(s.song_type || 'OST')) + '</span>' +
        '</div>'
      );
    }).join('');
    updateLoadMore('#songLoadMoreWrap', State.songs.length - State.songVisible);
  }

  // Event delegation: click bài hát
  const songListEl = $('#songList');
  if (songListEl) {
    songListEl.addEventListener('click', (e) => {
      const item = e.target.closest('.song-item');
      if (!item) return;
      const song = State.songs.find((s) => s.id === item.dataset.id);
      if (song) playSong(song);
    });
  }


  /* ──────────────────────────────────────────────────────
     10. ANIME DETAIL MODAL
     ────────────────────────────────────────────────────── */
  function openAnimeDetail(anime) {
    State.currentAnime = anime;
    renderAnimeDetail(anime);
    openModal('animeModal');
    // Mở lại modal luôn bắt đầu từ đầu trang — tránh sót lại trạng thái cuộn/header dính của lần mở trước.
    // Reset scroll PHẢI sau openModal: overlay lúc này mới display:flex nên scrollTop mới có hiệu lực.
    const ov = $('#animeModal');
    if (ov) {
      ov.scrollTop = 0;
      // Thu gọn ô bình luận lại 1 dòng (phòng trường hợp lần trước đóng modal khi đang soạn)
      const cBox = $('#commentBox');
      if (cBox) { cBox.style.height = ''; cBox.style.overflowY = 'hidden'; }
    }
    cancelReply(); // mở anime khác → xoá trạng thái "đang trả lời" còn sót lại
    clearCommentQuote(); // mở anime khác → bỏ luôn trích dẫn chỉ đọc còn sót lại
    loadComments(anime.id);
    newCaptcha();
    setupAnimeCommentsRealtime(anime.id); // realtime: bình luận anime mới đẩy tức thì
  }

  // Helper: sắp xếp tag để hiển thị — bỏ tag spoiler, sort theo rank giảm dần,
  // ưu tiên đưa Yuri / Girls Love lên đầu danh sách
  function sortedTagsForDisplay(tags) {
    const arr = (Array.isArray(tags) ? tags : []).filter((t) => t && t.name && !t.spoiler);
    const priorNames = new Set(['yuri', 'girls love']);
    // 1) Sort theo rank giảm dần (rank cao nhất trước)
    arr.sort((a, b) => (Number(b.rank) || 0) - (Number(a.rank) || 0));
    // 2) Đưa tag ưu tiên (Yuri / Girls Love) lên đầu, giữ nguyên thứ tự rank giữa nhóm
    const prior = [];
    const rest = [];
    arr.forEach((t) => (priorNames.has(String(t.name || '').toLowerCase()) ? prior : rest).push(t));
    return prior.concat(rest);
  }

  // Cập nhật nhanh dữ liệu AniList cho 1 anime đang mở chi tiết (chỉ admin)
  async function quickUpdateAnimeData(animeId) {
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return; }
    const a = State.animes.find((x) => String(x.id) === String(animeId)) || State.currentAnime;
    if (!a) { toast('Không tìm thấy anime.', 'error'); return; }
    const btn = $('#detailQuickUpdateBtn');
    if (btn) btn.disabled = true;
    toast('Đang cập nhật dữ liệu AniList cho ' + (a.title || ''), 'info');
    try {
      const media = await anilistFindMediaByTitle(a.title);
      if (!media) { await sleep(400); toast('Không tìm thấy trên AniList.', 'warning', 4000); return; }
      const mainStudio = anilistMainStudio(media);
      const producers = anilistProducers(media).filter((p) => p !== mainStudio);
      const patch = {
        title_romaji: (media.title && media.title.romaji) || a.title_romaji || '',
        title_native: (media.title && media.title.native) || a.title_native || '',
        start_date: anilistDateStr(media.startDate) || a.start_date || '',
        end_date: anilistDateStr(media.endDate) || a.end_date || '',
        season: mapAnilistSeason(media.season) || a.season || '',
        source: mapAnilistSource(media.source) || a.source || '',
        hashtag: media.hashtag || a.hashtag || '',
        producers
      };
      // Trạng thái phát hành
      if (media.status === 'RELEASING') patch.status = 'Đang chiếu';
      else if (media.status === 'NOT_YET_RELEASED') patch.status = 'Sắp chiếu';
      else if (media.status === 'FINISHED') patch.status = 'Hoàn thành';
      // Số tập
      if (media.episodes != null) patch.total_episodes = media.episodes;
      // Đánh giá cộng đồng (thang 100 → 10)
      if (media.averageScore != null) patch.rating = Math.round((media.averageScore / 10) * 10) / 10;
      // Studio: chỉ nếu chưa có
      if (!a.studio) patch.studio = mainStudio;
      // Tags: chỉ nếu chưa có
      const mediaTags = (Array.isArray(media.tags) ? media.tags : [])
        .filter((t) => t && t.name && !t.isMediaSpoiler && !t.isGeneralSpoiler)
        .map((t) => ({ name: String(t.name).trim(), rank: Number(t.rank) || 0, spoiler: false }));
      if (mediaTags.length && (!Array.isArray(a.tags) || !a.tags.length)) patch.tags = mediaTags;
      // Liên kết
      const freshLinks = anilistLinksFromMedia(media);
      if (freshLinks.length) patch.links = mergeLinksByKind(a.links || [], freshLinks);
      const { error } = await State.supabase.from('animes').update(patch).eq('id', a.id);
      if (error) throw error;
      Object.assign(a, patch);
      if (State.currentAnime && String(State.currentAnime.id) === String(a.id)) {
        State.currentAnime = a;
        renderAnimeDetail(a);
      }
      if (typeof renderAnimeGrid === 'function') renderAnimeGrid();
      toast('Đã cập nhật dữ liệu AniList cho ' + (a.title || ''), 'success', 5000);
    } catch (err) {
      console.warn('Lỗi cập nhật nhanh AniList cho', a.title, err);
      toast('Lỗi cập nhật: ' + (err && err.message ? err.message : err), 'error', 5000);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function renderAnimeDetail(a) {
    const el = $('#animeDetail');
    const genres = Array.isArray(a.genres) ? a.genres : [];
    const seiyuu = Array.isArray(a.seiyuu) ? a.seiyuu : [];
    const rating = Number(a.rating) || 0;
    const total = a.total_episodes || 0;

    // Trạng thái xem + điểm đánh giá: ưu tiên state RIÊNG của mình (đã login)
    const mine0 = myViewOf(a);
    const mySt = myStatusMeta(mine0.my_status);
    const myRating = Number(mine0.my_rating) || 0;
    const myIcons = State.isLoggedIn ? watchIconsHTML(a) : '';

    const poster = a.poster_url
      ? '<img src="' + esc(a.poster_url) + '" alt="' + esc(a.title) + '" loading="lazy" data-title="' + esc(a.title) + '" onerror="window.__posterFallback(this, this.dataset.title)" />'
      : '<div class="poster-fallback">🎞</div>';

    // Làm sạch synopsis: chuyển <br> thành xuống dòng, gộp dòng trống liên tiếp, cắt khoảng trắng 2 đầu để căn đều mượt hơn
    const synopsis =
      String(a.synopsis || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim() || 'Chưa có mô tả.';

    // ══ Phần trái: poster + thông tin nhanh ══
    const sideRows = [];
    if (a.status) {
      sideRows.push(
        '<div class="detail-side-row">' +
          '<span class="detail-side-label">Trạng thái</span>' +
          '<span class="detail-side-value">' + esc(a.status) + '</span>' +
        '</div>'
      );
    }
    sideRows.push(
      '<div class="detail-side-row">' +
        '<span class="detail-side-label">Điểm cộng đồng</span>' +
        '<span class="detail-side-value detail-rating">★ ' + rating.toFixed(1) + '/10</span>' +
      '</div>'
    );
    // Ngày phát hành (Start → End)
    const dateRange = formatDateRange(a.start_date, a.end_date);
    if (dateRange) {
      sideRows.push(
        '<div class="detail-side-row">' +
          '<span class="detail-side-label">Phát hành</span>' +
          '<span class="detail-side-value">' + esc(dateRange) + '</span>' +
        '</div>'
      );
    }
    // Mùa (click để lọc anime cùng mùa)
    const seasonVal = [a.season, a.year].filter(Boolean).join(' ');
    if (seasonVal) {
      sideRows.push(
        '<div class="detail-side-row">' +
          '<span class="detail-side-label">Mùa</span>' +
          '<span class="detail-side-value detail-side-link" data-search="' + esc([a.season, a.year].filter(Boolean).join(' ')) + '" title="Tìm anime theo mùa">' + esc(seasonVal) + '</span>' +
        '</div>'
      );
    }
    // Nguồn (click để lọc anime cùng nguồn)
    if (a.source) {
      sideRows.push(
        '<div class="detail-side-row">' +
          '<span class="detail-side-label">Nguồn</span>' +
          '<button type="button" class="detail-side-value detail-side-link" data-search="' + esc(a.source) + '" title="Tìm anime theo nguồn">' + esc(a.source) + '</button>' +
        '</div>'
      );
    }
    // Studio chính (click để lọc anime cùng studio)
    if (a.studio) {
      sideRows.push(
        '<div class="detail-side-row">' +
          '<span class="detail-side-label">Studio</span>' +
          '<button type="button" class="detail-side-value detail-side-link" data-search="' + esc(a.studio) + '" title="Tìm anime theo studio">' + esc(a.studio) + '</button>' +
        '</div>'
      );
    }
    // Producers (click để lọc)
    const producers = Array.isArray(a.producers) ? a.producers.filter(Boolean) : [];
    if (producers.length) {
      sideRows.push(
        '<div class="detail-side-row">' +
          '<span class="detail-side-label">Producers</span>' +
          '<span class="detail-side-value detail-side-producers">' +
            producers.map((p) =>
              '<button type="button" class="detail-producer-link" data-search="' + esc(p) + '" title="Tìm anime theo nhà sản xuất">' + esc(p) + '</button>'
            ).join('') +
          '</span>' +
        '</div>'
      );
    }

    // ══ Phần phải: thể loại (5 cái + nút mở rộng) + chips + synopsis + seiyuu ══
    const chips = [];
    const maxGenres = 5;
    const genreBtns = genres.map((g) =>
      '<button type="button" class="chip chip-btn" data-search="' + esc(g) + '" title="Tìm anime theo thể loại">' + esc(g) + '</button>'
    ).join('');
    const genreMore = genres.length > maxGenres
      ? '<button type="button" class="chip chip-more" data-genre-more title="Xem toàn bộ thể loại"><span data-more-caret>▾</span> <span data-more-label>' + (genres.length - maxGenres) + ' thể loại</span></button>'
      : '';
    const genreRow = '<div class="genre-chips' + (genres.length > maxGenres ? ' has-more' : '') + '">' + genreBtns + genreMore + '</div>';

    // Tag: hiện 3 tag rank cao nhất (ưu tiên Yuri/Girls Love) + nút "+N" bấm xổ toàn bộ tag tại chỗ, "−" để thu gọn
    const tagItems = sortedTagsForDisplay(a.tags);
    let tagRow = '';
    if (tagItems.length) {
      const maxTags = 3;
      const restTags = tagItems.slice(maxTags);
      const priorNames = new Set(['yuri', 'girls love']);
      const tagChip = (t) => {
        const isPrior = priorNames.has(String(t.name).toLowerCase());
        return '<button type="button" class="chip chip-tag' + (isPrior ? ' chip-tag-prior' : '') + '" data-search="' + esc(t.name) + '" title="Tìm anime theo tag: ' + esc(t.name) + '">' + esc(t.name) + '</button>';
      };
      const tagHtml = tagItems.map(tagChip).join('') + (restTags.length
        ? '<button type="button" class="chip chip-tag-more" data-tag-more title="Hiện/thu gọn toàn bộ tag"><span data-tag-more-label>+' + restTags.length + '</span></button>'
        : '');
      tagRow = '<div class="tag-chips' + (restTags.length ? ' has-more' : '') + '">' + tagHtml + '</div>';
    }
    // Thể loại + Tag nằm chung một dòng
    chips.push('<div class="meta-chips-row">' + genreRow + tagRow + '</div>');
    // Nguồn (click để lọc anime cùng nguồn)
    if (a.source) {
      chips.push('<button type="button" class="chip chip-btn" data-search="' + esc(a.source) + '" title="Tìm anime theo nguồn">📚 ' + esc(a.source) + '</button>');
    }
    // Hashtag (chỉ hiển thị)
    if (a.hashtag) {
      chips.push('<span class="chip chip-hashtag" title="Hashtag">🏷️ ' + esc(a.hashtag) + '</span>');
    }
    chips.push('<span class="chip">📺 ' + (total || '?') + ' tập</span>');
    chips.push('<span class="chip my-status-chip ' + mySt.cls + '">' + mySt.icon + ' ' + esc(mySt.label) + '</span>');
    if (myRating > 0) chips.push('<span class="chip chip-mine">♥ ' + myRating + '/10</span>');

    const seiyuuSection = seiyuu.length
      ? '<details class="detail-section detail-collapse">' +
          '<summary class="detail-collapse-head">' +
            '<h3 class="detail-section-title">🎤 Dàn diễn viên lồng tiếng (Seiyuu)</h3>' +
            '<span class="detail-collapse-caret">▾</span>' +
          '</summary>' +
          '<div class="seiyuu-grid">' +
            seiyuu.map((s) => {
              // 1 hàng 3 ô: ô 1 ảnh nhân vật tròn, ô 2 hai dòng tên (NV trên trái / DV dưới phải), ô 3 ảnh diễn viên tròn
              const charImg = s.charImage
                ? '<img src="' + esc(s.charImage) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'" />'
                : '<span>🎭</span>';
              const vaImg = s.image
                ? '<img src="' + esc(s.image) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'" />'
                : '<span>🎙</span>';
              return (
                '<div class="seiyuu-card">' +
                  '<div class="seiyuu-img seiyuu-img-char">' + charImg + '</div>' +
                  '<div class="seiyuu-mid">' +
                    '<div class="seiyuu-char-name">' + esc(s.character || '—') + '</div>' +
                    '<button type="button" class="seiyuu-name seiyuu-link" data-search="' + esc(s.name || '') + '" title="Tìm anime theo diễn viên">' + esc(s.name || '—') + '</button>' +
                  '</div>' +
                  '<div class="seiyuu-img seiyuu-img-va">' + vaImg + '</div>' +
                '</div>'
              );
            }).join('') +
          '</div>' +
        '</details>'
      : '';

    // Số lần đã xem + danh sách ngày tick "đã xem xong" (chỉ trang chi tiết anime)
    const wDates = (Array.isArray(a.watch_dates) ? a.watch_dates.filter(Boolean) : [])
      .slice().sort((x, y) => String(y).localeCompare(String(x))); // mới nhất lên đầu
    const wCount = wDates.length; // luôn hiển thị theo số ngày thực tế để không lệch
    const manyDates = wDates.length > 3;
    const dateItems = wDates.length
      ? wDates.map((d) =>
          '<div class="watch-date-row" data-date="' + esc(d) + '">' +
            '<span class="watch-date-txt" data-date-txt>📅 ' + esc(d) + '</span>' +
            (State.isAdmin
              ? '<span class="watch-date-actions">' +
                  '<button type="button" class="watch-date-edit" data-watch-edit="' + esc(d) + '" title="Sửa ngày">✏️</button>' +
                  '<button type="button" class="watch-date-del" data-watch-del="' + esc(d) + '" title="Xoá ngày này">✕</button>' +
                '</span>'
              : '') +
          '</div>'
        ).join('')
      : '<div class="watch-date-empty">Chưa có lần xem nào được ghi nhận.</div>';
    const watchSection =
      '<details class="detail-section detail-collapse detail-watch" data-anime="' + esc(a.id) + '">' +
        '<summary class="detail-collapse-head">' +
          '<h3 class="detail-section-title">' +
            '<span class="detail-watch-title-txt">🎞️ Số lần đã xem</span>' +
            '<span class="detail-watch-count">' + wCount + '</span>' +
            (State.isAdmin
              ? '<button type="button" class="btn btn-sm btn-primary detail-watch-again" id="btnWatchAgain">✅ Đã xem lần nữa</button>'
              : '') +
          '</h3>' +
          '<span class="detail-collapse-caret">▾</span>' +
        '</summary>' +
        '<div class="detail-watch-body">' +
          '<div class="watch-dates-list' + (manyDates ? ' many' : '') + '">' + dateItems + '</div>' +
        '</div>' +
      '</details>';

    // Liên kết — đọc sẵn từ Supabase (admin auto-fill/backfill), fallback live-fetch khi record chưa có;
    // nằm ngay dưới mục Dàn diễn viên lồng tiếng; bấm tiêu đề sổ ra danh sách liên kết
    const linksSection =
      '<details class="detail-section detail-collapse detail-links" data-anime="' + esc(a.id) + '">' +
        '<summary class="detail-collapse-head">' +
          '<h3 class="detail-section-title">' +
            '<span class="detail-links-title-txt">🔗 Liên kết</span>' +
          '</h3>' +
          '<span class="detail-collapse-caret">▾</span>' +
        '</summary>' +
        '<div class="detail-links-body" id="detailLinksBody">' +
          '<div class="links-loading" role="status">Đang tải liên kết...</div>' +
        '</div>' +
      '</details>';

    // Tên phụ (Native / Romaji / Synonyms) — tất cả hiển thị chung 1 hàng
    const altNames = [];
    if (a.title_native && a.title_native !== a.title) {
      altNames.push('<span class="detail-alias">' + esc(a.title_native) + ' <em>Native</em></span>');
    }
    if (a.title_romaji && a.title_romaji !== a.title && a.title_romaji !== a.title_native) {
      altNames.push('<span class="detail-alias">' + esc(a.title_romaji) + ' <em>Romaji</em></span>');
    }
    // Synonyms — hiển thị cùng hàng với Native/Romaji
    const synonyms = cleanAltTitles(a.title_synonyms)
      .filter((s) => s && s !== a.title && s !== a.title_native && s !== a.title_romaji);
    synonyms.forEach((s) => {
      altNames.push('<span class="detail-alias">' + esc(s) + ' <em class="detail-alias-tag">Other</em></span>');
    });

    el.innerHTML =
      '<div class="anime-detail">' +
        '<aside class="detail-side">' +
          '<figure class="anime-detail-poster">' + poster + '</figure>' +
          myIcons +
          '<div class="detail-side-meta">' + sideRows.join('') + '</div>' +
        '</aside>' +
        '<div class="detail-main">' +
          '<header class="detail-header">' +
            '<h2 class="detail-title">' + esc(a.title || '') + '</h2>' +
            (altNames.length ? '<div class="detail-aliases">' + altNames.join('') + '</div>' : '') +
          '</header>' +
          '<div class="detail-chips">' + chips.join('') + '</div>' +
          '<section class="detail-section">' +
            '<h3 class="detail-section-title detail-synopsis-head">' +
              '<span>📖 Tóm tắt (Synopsis)</span>' +
              '<button type="button" class="synopsis-translate-btn" id="synopsisTranslateBtn" data-anime="' + esc(a.id) + '" title="Dịch tóm tắt sang tiếng Việt">🌐 Dịch</button>' +
            '</h3>' +
            '<div class="detail-synopsis-scroll"><p class="detail-synopsis" id="synopsisText" data-original="' + esc(synopsis) + '">' + synopsisHTML(synopsis) + '</p></div>' +
          '</section>' +
          seiyuuSection +
          linksSection +
          watchSection +
        '</div>' +
      '</div>';

    // Liên kết: đọc từ Supabase nếu record đã có (instant, 0 request API ngoài) —
    // chỉ live-fetch (AniList → Jikan fallback) khi record cũ chưa có links
    if (Array.isArray(a.links) && a.links.length) {
      renderExtLinksInto($('#detailLinksBody'), { links: a.links });
    } else {
      loadExternalLinks(a);
    }
  }

  // Dãy icon trạng thái xem + điểm của tôi (mọi user đã login — lưu vào
  // user_anime_states RIÊNG; admin giữ hành vi cũ ghi kho chung) — bấm là lưu liền
  function watchIconsHTML(a) {
    const mine = myViewOf(a);
    const cur = myStatusMeta(mine.my_status);
    const myRating = Math.round(Number(mine.my_rating) || 0);
    const opts = [
      { value: 'Đã xem', icon: '✅', cls: 'my-watched' },
      { value: 'Đang xem', icon: '⏳', cls: 'my-watching' },
      { value: 'Muốn xem', icon: '➕', cls: 'my-planned' },
      { value: 'Chưa xem', icon: '⬜', cls: 'my-unwatched' }
    ];
    const icoBtn = (o) =>
      '<button type="button" class="watch-ico ' + o.cls + (o.value === cur.label ? ' on' : '') +
      '" data-status="' + esc(o.value) + '" title="' + (o.value === 'Đang xem' ? 'Đang xem — bấm để chọn tập đã xem' : o.value) + '">' + o.icon + '</button>';
    return (
      '<div class="detail-watch-icons" id="myTracker" data-anime="' + esc(a.id) + '">' +
        icoBtn(opts[0]) + icoBtn(opts[1]) + icoBtn(opts[2]) + icoBtn(opts[3]) +
        '<span class="watch-ico-sep" aria-hidden="true"></span>' +
        '<button type="button" class="watch-ico heart' + (myRating > 0 ? ' on' : '') + '" id="myRatingBtn" title="Điểm của tôi ' + (myRating > 0 ? myRating + '/10' : '(chưa chấm)') + ' — bấm để chấm ♥">♥' + (myRating > 0 ? '<b>' + myRating + '</b>' : '') + '</button>' +
        '<span class="watch-ico-sep" aria-hidden="true"></span>' +
        // Nút ✏️ Sửa — cùng dãy nút admin, bấm mở form sửa anime này
        '<button type="button" class="watch-ico edit" id="detailEditBtn" data-anime="' + esc(a.id) + '" title="Sửa thông tin anime này" aria-label="Sửa thông tin anime này">✏️</button>' +
        (State.isAdmin
          ? '<button type="button" class="watch-ico edit" id="detailQuickUpdateBtn" data-anime="' + esc(a.id) + '" title="Cập nhật dữ liệu từ AniList" aria-label="Cập nhật dữ liệu từ AniList">📋</button>'
          : '') +
      '</div>'
    );
  }

  // Lưu nhanh một/nhiều trường “của tôi” (my_status / my_rating / watched_episodes)
  // - Member: ghi user_anime_states RIÊNG (không đụng kho chung).
  // - Admin: giữ hành vi cũ — ghi thẳng kho chung (trang mặc định hiện điểm admin).
  async function saveMyTracker(animeId, patch) {
    if (!State.isLoggedIn) { toast('Đăng nhập để chấm điểm / lưu trạng thái.', 'warning'); return false; }
    // Đang xem list của user khác (chế độ ?u=) → CHỈ XEM: không có quyền chỉnh sửa.
    if (State.listMode === 'user') { toast('Đang xem list của user khác — chỉ xem, không chỉnh sửa được.', 'warning', 4000); return false; }
    if (!State.isAdmin) {
      const r = await saveMyState(animeId, patch);
      if (!r) return false;
      syncListItemState(animeId, patch);
      // Vá state mới vào object card/trang chi tiết (nếu không: lần đọc myViewOf KẾ TIẾP
      // vẫn thấy giá trị cũ trên object a → UI "nhảy về cũ" sau ~1s).
      // CHỈ gán 5 cột "của tôi" — KHÔNG gán cả r (r có user_id/anime_id/id/created_at...,
      // gán cả sẽ làm bẩn record kho chung và vỡ các chỗ so sánh id).
      try {
        const MY_COLS3 = ['my_status', 'my_rating', 'watched_episodes', 'watch_count', 'watch_dates'];
        const mine3 = {};
        MY_COLS3.forEach((c) => { if (r[c] !== undefined) mine3[c] = r[c]; });
        const ga = findGridAnime(animeId);
        if (ga && ga !== State.currentAnime) Object.assign(ga, mine3);
        if (State.currentAnime && String(State.currentAnime.id) === String(animeId)) {
          Object.assign(State.currentAnime, mine3);
        }
      } catch (_e) { /* ignore */ }
      // Sửa tại chỗ đúng thẻ vừa bấm (GIỐNG nhánh admin) → KHÔNG vẽ lại cả lưới,
      // không chạy cardIn, không reload poster → hết "chớp chớp" khi chấm ♥/trạng thái.
      const stFilter = $('#myStatusFilter');
      const canPatch = !(stFilter && stFilter.value && stFilter.value !== 'all')
        && patchAnimeCardMeta(animeId);
      if (!canPatch) renderAnimeGrid(true);   // fallback: thẻ không nằm trong trang hiện tại / đang lọc trạng thái
      if (State.currentAnime && String(State.currentAnime.id) === String(animeId)) {
        renderAnimeDetail(State.currentAnime);
      }
      return true;
    }
    const { error } = await State.supabase.from('animes').update(patch).eq('id', animeId);
    if (error) { toast('Lưu thất bại: ' + error.message, 'error', 5000); return false; }
    const idx = State.animes.findIndex((x) => String(x.id) === String(animeId));
    if (idx > -1) {
      Object.assign(State.animes[idx], patch);
      syncListItemState(animeId, patch); // vá card đang xem ở chế độ mine/user
      // Admin cũng có row states riêng (migrated từ điểm cũ) — vá luôn trong RAM
      // để myViewOf không hiện giá trị cũ sau khi admin vừa chấm.
      if (State.myStates[String(animeId)]) Object.assign(State.myStates[String(animeId)], patch);
      // Trigger DB đã set updated_at = now(), nhưng dữ liệu trong bộ nhớ chưa có
      // → tự set luôn để sắp xếp "Gần đây" đưa anime vừa cập nhật lên đầu ngay.
      State.animes[idx].updated_at = new Date().toISOString();
      if (State.currentAnime && String(State.currentAnime.id) === String(animeId)) {
        State.currentAnime = State.animes[idx];
      }
    }
    // Cập nhật danh sách: ưu tiên sửa tại chỗ đúng thẻ vừa đổi (không vẽ lại cả lưới
    // → không chạy lại animation cardIn, không reload poster, không "chớp").
    // Chỉ vẽ lại khi thật sự không sửa tại chỗ được:
    //   • đang lọc theo trạng thái xem → thẻ có thể phải rời khỏi / vào kết quả lọc
    //   • thẻ không nằm trong trang hiện tại (lọc/sắp xếp đã đẩy sang trang khác)
    const stFilter = $('#myStatusFilter');
    const canPatch = !(stFilter && stFilter.value && stFilter.value !== 'all')
      && patchAnimeCardMeta(animeId);
    if (!canPatch) {
      renderAnimeGrid(true);            // quiet = không phát lại cardIn (render ẩn ầm ầm)
    }
    if (State.currentAnime && String(State.currentAnime.id) === String(animeId)) {
      renderAnimeDetail(State.currentAnime);
    }
    return true;
  }

  // Bật/tắt bản dịch Google của phần tóm tắt (chỉ hiển thị ở máy người xem, không lưu DB).
  // Lần đầu bấm "Dịch" sẽ gọi API Google 1 lần rồi cache; bấm lần sau chỉ bật/tắt hiển thị bản cache.
  async function toggleSynopsisTranslation(animeId) {
    const head = $('#synopsisTranslateBtn');
    const p = $('#synopsisText');
    if (!p || !head) return;
    const original = p.dataset.original != null ? p.dataset.original : p.textContent.trim();
    p.dataset.original = original;

    // Đang hiển thị bản gốc -> cần dịch
    if (p.dataset.mode !== 'translated') {
      // 1) Nếu đã cache bản dịch trước đó thì dùng lại, không gọi API mới
      const cached = State.synopsisCache.get(String(animeId));
      if (cached && cached.translated != null) {
        p.textContent = cached.translated;
        p.dataset.mode = 'translated';
        head.textContent = '🌐 Gốc';
        head.title = 'Trở về bản tóm tắt gốc';
        return;
      }
      // 2) Chưa có cache -> gọi Google Translate (miễn phí, không cần API key)
      head.disabled = true;
      head.textContent = '🌐 Đang dịch…';
      try {
        const src = original.slice(0, 4500); // tránh text quá dài bị Google cắt
        const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=vi&dt=t&q=' + encodeURIComponent(src);
        const r = await fetch(url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        const translated = (Array.isArray(data) && Array.isArray(data[0]))
          ? data[0].map((seg) => (seg && seg[0]) || '').join('')
          : '';
        if (!translated.trim()) throw new Error('empty');
        State.synopsisCache.set(String(animeId), { original, translated });
        p.textContent = translated;
        p.dataset.mode = 'translated';
        head.textContent = '🌐 Gốc';
        head.title = 'Trở về bản tóm tắt gốc';
      } catch (err) {
        head.textContent = '🌐 Dịch';
        head.title = 'Dịch tóm tắt sang tiếng Việt';
        toast('Không dịch được tóm tắt. Vui lòng thử lại.', 'error', 4000);
      } finally {
        head.disabled = false;
      }
      return;
    }

    // 3) Đang hiển thị bản dịch -> trở về bản gốc (bản dịch vẫn còn cache để bật lại sau)
    p.textContent = original;
    p.dataset.mode = 'original';
    head.textContent = '🌐 Dịch';
    head.title = 'Dịch tóm tắt sang tiếng Việt';
  }

  // Ghi nhận thêm 1 lần đã xem xong: +1 watch_count + thêm ngày hôm nay vào watch_dates
  async function recordWatch(animeId) {
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return false; }
    const a = State.animes.find((x) => String(x.id) === String(animeId));
    if (!a) return false;
    const dates = (Array.isArray(a.watch_dates) ? a.watch_dates : []).filter(Boolean);
    const now = new Date();
    const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0'); // YYYY-MM-DD (giờ địa phương)
    if (dates.includes(today)) {
      toast('Hôm nay (📅 ' + today + ') đã được ghi nhận rồi.', 'warning');
      return false;
    }
    dates.push(today);
    const patch = {
      watch_count: dates.length,
      watch_dates: dates
    };
    const ok = await saveMyTracker(animeId, patch);
    if (ok) toast('Đã ghi nhận: xem xong lần ' + patch.watch_count + ' (📅 ' + today + ') ✅', 'success');
    return ok;
  }

  // Xoá một ngày đã xem khỏi danh sách (watch_dates) + giảm watch_count theo
  async function removeWatchDate(animeId, date) {
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return false; }
    const a = State.animes.find((x) => String(x.id) === String(animeId));
    if (!a) return false;
    const dates = (Array.isArray(a.watch_dates) ? a.watch_dates : []).filter((d) => d !== date);
    const patch = {
      watch_dates: dates,
      watch_count: dates.length // luôn đồng bộ = số ngày còn lại
    };
    const ok = await saveMyTracker(animeId, patch);
    if (ok) toast('Đã xoá ngày ' + date + ' 📅', 'success');
    return ok;
  }

  // Sửa một ngày đã xem (admin): đổi ngày cũ thành ngày mới, không làm đổi số lần
  async function editWatchDate(animeId, oldDate, newDate) {
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return false; }
    oldDate = String(oldDate || '').trim();
    newDate = String(newDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) { toast('Ngày không hợp lệ.', 'error'); return false; }
    if (oldDate === newDate) return true;
    const a = State.animes.find((x) => String(x.id) === String(animeId));
    if (!a) return false;
    const dates = (Array.isArray(a.watch_dates) ? a.watch_dates : []).filter(Boolean);
    const idx = dates.indexOf(oldDate);
    if (idx === -1) return false;
    dates[idx] = newDate;
    const patch = { watch_dates: dates, watch_count: dates.length };
    const ok = await saveMyTracker(animeId, patch);
    if (ok) toast('Đã sửa ngày: ' + oldDate + ' → ' + newDate + ' 📅', 'success');
    return ok;
  }

  // Tính phần điều chỉnh "số lần xem + danh sách ngày xem" khi ĐỔI trạng thái xem.
  // Hàm thuần (không gọi mạng) để dùng CHUNG cho cả 2 đường:
  //   • bấm nút trạng thái ngoài card  → syncWatchOnStatus()
  //   • chọn trạng thái trong form admin → saveAnime()
  //   chọn "Đã xem" (từ trạng thái khác) → +1 lần + thêm ngày hôm nay (nếu chưa có hôm nay)
  //   rời "Đã xem" thành "Chưa xem"      → bỏ ngày xem gần nhất, giảm 1 lần
  function watchDatesPatchForStatusChange(oldStatus, oldDates, newStatus) {
    const patch = {};
    const dates = (Array.isArray(oldDates) ? oldDates : []).filter(Boolean);
    if (newStatus === 'Đã xem' && String(oldStatus || '') !== 'Đã xem') {
      const now = new Date();
      const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
      if (!dates.includes(today)) {
        dates.push(today);
        patch.watch_dates = dates;
        patch.watch_count = dates.length;
      }
    } else if (newStatus === 'Chưa xem' && String(oldStatus || '') === 'Đã xem') {
      if (dates.length) {
        dates.pop(); // xoá lần xem gần nhất
        patch.watch_dates = dates;
        patch.watch_count = dates.length;
      }
    }
    return patch;
  }

  // Đặt trạng thái xem + tự đồng bộ số lần đã xem (dùng khi bấm nút ngoài card)
  async function syncWatchOnStatus(animeId, newStatus, extra) {
    const a = findGridAnime(animeId);
    if (!a) return false;
    // Trạng thái + ngày xem CŨ phải lấy của CHÍNH người dùng (myViewOf) —
    // trước đây lấy cột chung → member bị dính watch_dates của admin vào state.
    const mine = myViewOf(a);
    const patch = Object.assign(
      { my_status: newStatus },
      watchDatesPatchForStatusChange(mine.my_status, mine.watch_dates, newStatus)
    );
    if (extra) Object.assign(patch, extra);
    return saveMyTracker(animeId, patch);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ── Popup mini: chọn tập đã xem / chấm điểm ♥ ──
  function closeMiniPop() {
    const a = $('#epPop'); if (a) a.classList.add('hidden');
    const b = $('#heartPop'); if (b) b.classList.add('hidden');
    const c = $('#statusPop'); if (c) c.classList.add('hidden');
  }
  function openMiniPop(pop, anchor) {
    closeMiniPop();
    pop.classList.remove('hidden');
    const r = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    let left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
    let top = r.bottom + 6;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }

  // Popup chọn tập đã xem (1 → tổng tập), lưu watched_episodes + trạng thái
  function openEpisodePop(anchor, id) {
    const a = findGridAnime(id);
    if (!a) return;
    const total = Number(a.total_episodes) || 0;
    const cur = Number(myViewOf(a).watched_episodes) || 0; // số tập của CHÍNH user (không phải admin)
    const max = total > 0 ? total : Math.max(cur * 2, 12);
    let opts = '';
    for (let i = 1; i <= max; i++) {
      opts += '<button type="button" class="ep-opt' + (i === cur ? ' cur' : '') + '" data-ep="' + i + '">' + i + '</button>';
    }
    const pop = $('#epPop');
    if (!pop) return;
    pop.dataset.anime = String(a.id);
    pop.style.minWidth = '190px';
    pop.innerHTML = '<div class="mini-pop-title">🎬 Đã xem đến tập...</div><div class="mini-pop-grid">' + opts + '</div>';
    openMiniPop(pop, anchor);
  }

  // Popup chấm điểm ♥ (10 ♥ + nút xoá)
  function openHeartPop(anchor, id) {
    const a = findGridAnime(id);
    if (!a) return;
    const cur = Math.max(0, Math.min(10, Math.round(Number(myViewOf(a).my_rating) || 0))); // điểm của CHÍNH user
    let hearts = '<button type="button" class="heart-opt heart-clear" data-val="0" title="Xoá điểm">✕</button>';
    for (let i = 1; i <= 10; i++) {
      hearts += '<button type="button" class="heart-opt' + (i <= cur ? ' on' : '') + '" data-val="' + i + '" title="' + i + '/10">' + (i <= cur ? '♥' : '♡') + '</button>';
    }
    const pop = $('#heartPop');
    if (!pop) return;
    pop.dataset.anime = String(a.id);
    pop.style.minWidth = '';
    pop.innerHTML = '<div class="mini-pop-title">♥ Chấm điểm (0–10) — bấm 1 cái là lưu</div><div class="mini-pop-hearts">' + hearts + '</div>';
    openMiniPop(pop, anchor);
  }

  // Menu trạng thái nhanh trên card: 4 lựa chọn (bấm 🌸 → chọn 1, lưu liền; "Đang xem" mở popup chọn tập)
  function openStatusMenu(anchor, id) {
    const a = findGridAnime(id);
    if (!a) return;
    const cur = myStatusMeta(myViewOf(a).my_status).label; // trạng thái của CHÍNH user
    const items = [
      { label: 'Muốn xem', icon: '➕', hint: '' },
      { label: 'Đã xem', icon: '✅', hint: '' },
      { label: 'Chưa xem', icon: '⬜', hint: '' },
      { label: 'Đang xem', icon: '⏳', hint: 'chọn tập đã xem' }
    ];
    const btns = items.map((it) =>
      '<button type="button" class="status-opt' + (it.label === cur ? ' cur' : '') + '" data-status="' + it.label + '">' +
        '<span class="status-opt-ico">' + it.icon + '</span>' +
        '<span class="status-opt-txt">' + it.label + (it.hint ? ' <small>(' + it.hint + ')</small>' : '') + '</span>' +
      '</button>'
    ).join('');
    const pop = $('#statusPop');
    if (!pop) return;
    pop.dataset.anime = String(a.id);
    pop.style.minWidth = '180px';
    pop.innerHTML = '<div class="mini-pop-title">🌸 Đặt trạng thái xem</div><div class="mini-pop-statuses">' + btns + '</div>';
    openMiniPop(pop, anchor);
  }
  async function pickEpisode(id, ep) {
    const a = State.animes.find((x) => String(x.id) === String(id));
    if (!a) return;
    const total = Number(a.total_episodes) || 0;
    const val = Math.max(1, Math.min(Number(ep) || 1, total > 0 ? total : Infinity));
    closeMiniPop();
    const my_status = total > 0 && val >= total ? 'Đã xem' : 'Đang xem';
    await syncWatchOnStatus(id, my_status, { watched_episodes: val });
    toast('Đã cập nhật: xem đến tập ' + val + '/' + (total || '?') + (my_status === 'Đã xem' ? ' ✅' : ''), 'success');
  }

  async function pickHeart(id, val) {
    closeMiniPop();
    const v = Math.max(0, Math.min(10, Number(val) || 0));
    await saveMyTracker(id, { my_rating: v });
    toast(v > 0 ? 'Đã chấm ' + v + '/10 ♥' : 'Đã xoá điểm ♥', 'success');
  }

  // Nút 🌸 trên card: mở menu trạng thái (chọn 1 trong 4; "Đang xem" mở tiếp popup chọn tập)
  function handleCardQuick(ev, kind, id, btn) {
    if (kind === 'menu') {
      ev.__popOpened = true;
      openStatusMenu(btn, id);
    }
  }

  /* ──────────────────────────────────────────────────────
     11. BÌNH LUẬN (comment section)
     ────────────────────────────────────────────────────── */
  async function loadComments(animeId) {
    const list = $('#commentList');
    const empty = $('#commentEmpty');
    const loadEl = $('#commentLoading');
    const ov = $('#animeModal');
    /* ── Reload cùng anime (sau gửi/pin/xóa) ──
       Giữ danh sách đang hiển thị nguyên vẹn → KHÔNG rút sập xuống spinner.
       Nếu co thành spinner, chiều cao modal tụt → trình duyệt tự cuộnscrollTop
       về đầu tab chi tiết anime (nguyên nhân chính của lỗi "nhảy lên đầu"). */
    const isReload = State.commentLoadedAnimeId === String(animeId)
                   && (State.commentAll || []).length > 0;
    /* Lưu vị trí cuộn modal để khôi phục sau render (phòng ngừa lệch layout) */
    const savedScroll = ov ? ov.scrollTop : 0;
    if (!isReload) {
      loadEl.classList.remove('hidden');
      list.classList.add('hidden');
    }
    empty.classList.add('hidden');
    const { data, error } = await State.supabase
      .from('comments')
      .select('*')
      .eq('anime_id', animeId)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(100);
    loadEl.classList.add('hidden');
    if (error) {
      console.error('Lỗi đọc bình luận:', error);
      if (!isReload) {
        list.innerHTML = '<p class="empty-desc">Không tải được bình luận.</p>';
        list.classList.remove('hidden');
      }
      return;
    }
    const comments = data || [];
    State.commentAll = comments;
    State.commentLoadedAnimeId = String(animeId);
    if (!isReload) State.commentPage = 1;   // lần đầu: giữ trang 1; reload giữ nguyên trang hiện tại
    renderCommentList();
    /* Khôi phục vị trí cuộn — tránh nhảy về đầu tab sau khi gửi bình luận */
    if (isReload && ov && savedScroll > 0) {
      requestAnimationFrame(() => { ov.scrollTop = savedScroll; });
    }
  }

  function renderCommentList() {
    const list = $('#commentList');
    /* Nếu composer đang inline trong 1 comment (trả lời), đưa về vị trí gốc
       TRƯỚC KHI innerHTML reset — nếu không, composer sẽ bị xoá cùng DOM cũ. */
    restoreComposerHome();
    const empty = $('#commentEmpty');
    const comments = State.commentAll || [];
    if (comments.length === 0) {
      list.innerHTML = '';
      list.classList.add('hidden');
      empty.classList.remove('hidden');
      renderCommentPagination();
      if (State.replyTo) cancelReply(); // không còn bình luận nào → thoát trạng thái reply
      return;
    }
    empty.classList.add('hidden');
    list.classList.remove('hidden');
    // Reply threading: bình luận gốc = parent_id null; reply con nhóm dưới cha.
    // Edge case: nếu không còn bình luận gốc nào (cha nằm ngoài limit 100) → coi
    // mọi comment là gốc để hiển thị, tránh trang trống.
    const rootComments = comments.filter((c) => !c.parent_id);
    const roots = rootComments.length > 0 ? rootComments : comments;
    const totalPages = Math.max(1, Math.ceil(roots.length / State.commentPerPage));
    const page = Math.min(Math.max(1, State.commentPage), totalPages);
    State.commentPage = page;
    const start = (page - 1) * State.commentPerPage;
    const visibleRoots = roots.slice(start, start + State.commentPerPage);
    // Bản đồ id → comment để render nhãn "↳ Trả lời @tên cha" và nhảy tới cha
    const cmap = {};
    comments.forEach((c) => { cmap[String(c.id)] = c; });
    const html = visibleRoots.map((root) => {
      // Các reply của cha này, theo thứ tự thời gian (cũ → mới, như một cuộc hội thoại)
      const replies = comments
        .filter((c) => c.parent_id && String(c.parent_id) === String(root.id))
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      return (
        commentHTML(root, cmap) +
        (replies.length
          ? '<div class="comment-replies">' + replies.map((r) => commentHTML(r, cmap)).join('') + '</div>'
          : '')
      );
    }).join('');
    list.innerHTML = html;
    renderCommentPagination();
    /* Nếu vẫn đang trả lời (real-time / đổi trang cập nhật lại danh sách),
       đặt composer trở lại vào comment đang reply. */
    if (State.replyTo) {
      const target = list.querySelector('.comment-item[data-id="' + String(State.replyTo.id) + '"]');
      const composer = $('#composer');
      if (target && composer) {
        target.appendChild(composer);
        target.classList.add('reply-active');
      } else {
        cancelReply(); // comment đang reply đã bị xoá/hết trang → thoát trạng thái reply
      }
    }
  }

  // Thanh phân trang bình luận — cụm ‹ trang hiện tại › cố định giữa thanh, số trang 2 bên
  function renderCommentPagination() {
    const wrap = $('#commentPagination');
    if (!wrap) return;
    const comments = State.commentAll || [];
    // Phân trang chỉ tính bình luận gốc; reply con nằm lồng bên dưới cha của chúng.
    const rootCount = comments.filter((c) => !c.parent_id).length;
    const totalPages = Math.max(1, Math.ceil(rootCount / State.commentPerPage));
    if (rootCount === 0 || totalPages <= 1) {
      wrap.classList.add('hidden');
      wrap.innerHTML = '';
      return;
    }
    wrap.classList.remove('hidden');
    const page = State.commentPage;
    const seq = buildPagerPages(page, totalPages);
    // Trang 1 & trang cuối → thêm class edge (cỡ nhỏ, màu mờ) để phân biệt thay cho dấu …
    const numBtn = (p) => '<button type="button" class="comment-page-btn' + (p === 1 || p === totalPages ? ' edge' : '') + '" data-cpage="' + p + '">' + p + '</button>';
    const cell = (arr) => arr.map(numBtn).join('');
    const atStart = page <= 1;
    const atEnd = page >= totalPages;
    wrap.innerHTML =
      // Trước dồn sát cụm (từ trái sang), sau dàn từ cụm (sang phải) — 2 cột chia đều
      // nên cụm ‹ input › luôn cùng 1 tọa độ giữa thanh dù dãy số đổi độ rộng.
      '<div class="comment-page-before">' + cell(seq.before) + '</div>' +
      '<div class="comment-page-cluster">' +
        '<button type="button" class="comment-page-btn comment-page-arrow' + (atStart ? ' disabled' : '') + '" data-cpage="' + (page - 1) + '" title="Trang trước" ' + (atStart ? 'disabled ' : '') + '>‹</button>' +
        // Trang hiện tại = ô nhập luôn: bấm vào gõ số rồi Enter để nhảy thẳng (không nút riêng, không nhãn)
        '<input type="number" class="comment-page-input" inputmode="numeric" min="1" max="' + totalPages + '" value="' + page + '" data-total="' + totalPages + '" title="Trang hiện tại — gõ số trang rồi bấm Enter để chuyển" aria-label="Trang hiện tại — gõ số trang rồi bấm Enter để chuyển" />' +
        '<button type="button" class="comment-page-btn comment-page-arrow' + (atEnd ? ' disabled' : '') + '" data-cpage="' + (page + 1) + '" title="Trang sau" ' + (atEnd ? 'disabled ' : '') + '>›</button>' +
      '</div>' +
      '<div class="comment-page-after">' + cell(seq.after) + '</div>';
  }

  function commentHTML(c, cmap) {
    const isPinned = !!c.is_pinned;
    const isReply = !!c.parent_id;
    const author = c.author_name || 'Ẩn danh';
    // Reply threading — nhãn "↳ @tên cha" cho reply con (bấm để nhảy tới bình luận cha)
    const parentC = isReply && cmap ? cmap[String(c.parent_id)] : null;
    const replyBadge = isReply
      ? '<div class="comment-reply-to">↳ Trả lời ' +
          (parentC
            ? '<button type="button" class="reply-to-jump" data-reply-go="' + esc(parentC.id) + '" title="Nhảy tới bình luận gốc">@' + esc(parentC.author_name || 'Ẩn danh') + '</button>'
            : '<span class="reply-to-ghost">@' + esc(author) + '</span>') +
        '</div>'
      : '';
    let actions =
      '<div class="comment-actions">' +
      // Reply threading (1 cấp): chỉ reply được lên bình luận GỐC.
      // Reply con không hiện nút "Trả lời" — server trigger cũng từ chối lồng > 1 cấp.
      (!isReply
        ? '<button class="comment-action-btn" data-reply-to="' + esc(c.id) + '" data-reply-author="' + esc(author) + '" title="Trả lời trực tiếp bình luận này">💬 Trả lời</button>'
        : '') +
        '<button class="comment-action-btn" data-quote-src="' + esc(c.content) + '" data-quote-author="' + esc(author) + '" title="Chèn trích dẫn vào ô soạn">❝</button>';
    if (State.isAdmin) {
      // Reply con không cho ghim (chỉ bình luận gốc mới ghim được)
      if (!isReply) {
        actions +=
          '<button class="comment-action-btn" data-act="pin" data-id="' + esc(c.id) + '" title="' + (isPinned ? 'Bỏ ghim' : 'Ghim') + '">' + (isPinned ? '📌 Ghim' : '📍 Ghim') + '</button>';
      }
      actions +=
          '<button class="comment-action-btn danger" data-act="del" data-id="' + esc(c.id) + '" title="Xóa">🗑</button>';
    }
    actions += '</div>';
    // Nội dung dài > 400 ký tự → thu gọn + nút xem thêm / thu gọn lại
    const bodyHtml = renderRichText(c.content);
    const bodyInner = '<div class="comment-body long-text-body">' + bodyHtml + '</div>';
    const body = String(c.content || '').length > 400
      ? '<div class="long-text" data-expanded="false">' + bodyInner + '<button type="button" class="long-text-toggle">Xem thêm ▾</button></div>'
      : bodyInner;
    return (
      '<div class="comment-item' + (isPinned ? ' pinned' : '') + (isReply ? ' is-reply' : '') + '" data-id="' + esc(c.id) + '">' +
        replyBadge +
        '<div class="comment-head">' +
          // Bấm tên tác giả → mở list công khai ?u=username (list riêng tư / không tồn tại → toast).
          // Tên không map được thành username (khách, tên cũ...) → giữ span thường.
          (() => {
            const _au = authorToUsername(author);
            return _au
              ? '<button type="button" class="comment-author author-list-link" data-author-list="' + esc(_au) + '" title="Mở list anime của ' + esc(_au) + '">' + esc(author) + '</button>'
              : '<span class="comment-author">' + esc(author) + '</span>';
          })() +
          (isPinned ? '<span class="pin-badge">📌 Đã ghim</span>' : '') +
          '<span class="comment-time">' + timeAgo(c.created_at) + '</span>' +
          actions +
        '</div>' +
        body +
      '</div>'
    );
  }

  // Tải toàn bộ chat chung (anime_id = null + tất cả bình luận trong phim, kèm tên anime)
  async function loadGlobalChat() {
    if (!State.supabase) return;
    // Luôn fetch mới từ Supabase (mỗi lần vào web là tải dữ liệu mới nhất).
    // Chọn đúng cột mà renderGlobalChat/chatHTML dùng thay vì select('*') — cắt payload;
    // bảng comments KHÔNG có cột updated_at (computeMaxUpdated trên chat trả Date.now()
    // như cũ, cache chat hiện chỉ ghi không đọc nên không đổi hành vi).
    const { data, error } = await State.supabase
      .from('comments')
      .select('id, parent_id, anime_id, author_name, content, is_pinned, created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      console.error('Lỗi đọc chat chung:', error);
      return;
    }
    const comments = data || [];
    const animeMap = {};
    State.animes.forEach((a) => { animeMap[String(a.id)] = a; });
    State.chatAll = comments;
    State.chatMap = animeMap;
    renderGlobalChat();
  }

  // Render chat chung: preview (3 tin) khi thu gọn; list đầy đủ khi mở rộng
  function renderGlobalChat() {
    const comments = State.chatAll || [];
    const map = State.chatMap || {};

    // Badge trên nút bong bóng: tổng số tin hiện có
    const badge = $('#chatFabBadge');
    const fab = $('#chatFab');
    if (badge) {
      badge.textContent = comments.length > 0 ? String(comments.length) : '';
      badge.hidden = comments.length === 0;
    }
    if (fab) {
      fab.setAttribute('aria-label', comments.length > 0
        ? 'Mở Chat All (' + comments.length + ' tin)'
        : 'Mở Chat All');
    }

    // List đầy đủ
    const list = $('#chatList');
    const empty = $('#chatEmpty');
    if (comments.length === 0) {
      if (list) list.innerHTML = '';
      if (empty) empty.classList.remove('hidden');
      updateLoadMore('#chatLoadMoreWrap', 0);
      return;
    }
    if (empty) empty.classList.add('hidden');
    const visible = comments.slice(0, State.chatVisible);
    // Giữ vị trí đọc (Discord-style) khi "Xem thêm tin cũ": tin cũ được chèn lên phía trên,
    // nên đo scrollHeight/scrollTop TRƯỚC khi rebuild rồi hoàn nguyên theo delta sau khi vẽ lại,
    // để vùng đang nhìn không bị nhảy lên đầu chat.
    const wrap = $('#chatMessages') || $('#chatDockBody');
    const prevScrollHeight = wrap ? wrap.scrollHeight : 0;
    const prevScrollTop = wrap ? wrap.scrollTop : 0;
    const wasScrolledToBottom = wrap ? (wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight) < 2 : true;
    if (list) {
      list.classList.remove('hidden');
      // Discord style: tin mới nhất ở dưới cùng, tin cũ hơn ở phía trên
      list.innerHTML = visible.slice().reverse().map((c) => chatHTML(c, map)).join('');
    }
    // Khôi phục vị trí sau khi đã chèn thêm tin cũ phía trên
    if (wrap) {
      if (wasScrolledToBottom) {
        // Đang đọc tin mới nhất → bám sát đáy (tin mới nhất)
        wrap.scrollTop = wrap.scrollHeight;
      } else {
        // Đang đọc tin cũ → giữ nguyên neo bằng delta chiều cao mới tăng thêm
        wrap.scrollTop = prevScrollTop + (wrap.scrollHeight - prevScrollHeight);
      }
    }
    updateLoadMore('#chatLoadMoreWrap', comments.length - State.chatVisible);
  }

  // Cuộn vùng tin chat xuống dưới cùng (hiển thị tin mới nhất)
  function scrollChatToBottom() {
    const wrap = $('#chatMessages') || $('#chatDockBody');
    if (wrap) wrap.scrollTop = wrap.scrollHeight;
  }

  // Cuộn lên gần đầu vùng tin → tự nạp thêm 20 tin cũ (không cần bấm nút).
  // Giữ neo vị trí đọc bằng delta scrollHeight (logic trong renderGlobalChat) nên không bị nhảy.
  let _chatScrollBound = false;
  function bindChatInfiniteScroll() {
    if (_chatScrollBound) return;
    const wrap = $('#chatMessages') || $('#chatDockBody');
    if (!wrap) return;
    _chatScrollBound = true;
    wrap.addEventListener('scroll', () => {
      if (!State.chatExpanded) return;
      if (wrap.scrollTop > 120) return; // chỉ nạp khi đã lên gần đầu
      const total = (State.chatAll || []).length;
      if (State.chatVisible >= total) return; // hết tin cũ
      State.chatVisible = Math.min(total, State.chatVisible + 20);
      renderGlobalChat();
    }, { passive: true });
  }

  /* ──────────────────────────────────────────────────────
     REALTIME — Postgres Changes
     Chat All (anime_id = null) & bình luận anime (anime_id = X)
     Không cần refetch manual sau khi gửi — WebSocket đẩy event.
     ────────────────────────────────────────────────────── */

  // Đồng bộ lại cache chat sau khi State.chatAll thay đổi theo thời gian thực
  function syncChatCache() {
    try { persistPubCachePart('chat', State.chatAll, computeMaxUpdated(State.chatAll)); } catch (_e) {}
  }

  // Cập nhật badge trên nút bong bóng chat
  function updateChatBadge() {
    const comments = State.chatAll || [];
    const badge = $('#chatFabBadge');
    if (badge) {
      badge.textContent = comments.length > 0 ? String(comments.length) : '';
      badge.hidden = comments.length === 0;
    }
    const fab = $('#chatFab');
    if (fab) {
      fab.setAttribute('aria-label', comments.length > 0
        ? 'Mở Chat All (' + comments.length + ' tin)'
        : 'Mở Chat All');
    }
  }

  // Đưa 1 tin mới (real-time) vào đầu State.chatAll nếu chưa có (tránh trùng lặp)
  function onNewChat(row) {
    if (!row || !row.id) return;
    const exists = (State.chatAll || []).some((c) => c && String(c.id) === String(row.id));
    if (exists) return;
    State.chatAll = [row].concat(State.chatAll || []).slice(0, 100);
    updateChatBadge();
    renderGlobalChat();
    syncChatCache();
  }

  // Xoá 1 tin (real-time, admin xoá) khỏi State.chatAll
  function onDeleteChat(id) {
    if (!id) return;
    const before = (State.chatAll || []).length;
    State.chatAll = (State.chatAll || []).filter((c) => c && String(c.id) !== String(id));
    if (State.chatAll.length === before) return; // không có thay đổi
    updateChatBadge();
    renderGlobalChat();
    syncChatCache();
  }

  // Mở channel realtime cho Chat All — gọi 1 lần khi khởi tạo web
  function setupChatRealtime() {
    if (!State.supabase || State.chatRT) return;
    State.chatRT = State.supabase
      .channel('chat-all')
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'comments', filter: 'anime_id=is.null' },
        (payload) => onNewChat(payload.new)
      )
      .on('postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'comments', filter: 'anime_id=is.null' },
        (payload) => onDeleteChat(payload.old && payload.old.id)
      )
      .subscribe();
  }

  // Bình luận anime: mở channel khi mở modal, đóng channel cũ nếu có
  function setupAnimeCommentsRealtime(animeId) {
    if (!State.supabase) return;
    if (State.animeRT) {
      State.supabase.removeChannel(State.animeRT);
      State.animeRT = null;
    }
    if (!animeId) return;
    const chanId = 'anime-comments-' + String(animeId);
    State.animeRT = State.supabase
      .channel(chanId)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'comments', filter: 'anime_id=eq.' + animeId },
        (payload) => onNewAnimeComment(payload.new)
      )
      .on('postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'comments', filter: 'anime_id=eq.' + animeId },
        (payload) => onDeleteAnimeComment(payload.old && payload.old.id)
      )
      .subscribe();
  }

  // Thêm bình luận anime real-time vào State.commentAll rồi render lại (giữ phân trang)
  function onNewAnimeComment(row) {
    if (!row || !row.id) return;
    const exists = (State.commentAll || []).some((c) => c && String(c.id) === String(row.id));
    if (exists) return;
    const list = State.commentAll || [];
    if (row.parent_id) {
      // Reply con: chèn ngay SAU cha, đứng sau các reply cũ của cha (giữ thứ tự hội thoại)
      const pIdx = list.findIndex((c) => String(c.id) === String(row.parent_id));
      if (pIdx !== -1) {
        let idx = pIdx + 1;
        while (idx < list.length && String(list[idx].parent_id) === String(row.parent_id)) idx++;
        list.splice(idx, 0, row);
      } else {
        // Cha chưa nằm trong danh sách đã load (do giới hạn 100) → đưa lên như bình luận gốc
        const insertAt = list.findIndex((c) => !c.is_pinned);
        list.splice(insertAt === -1 ? list.length : insertAt, 0, row);
      }
    } else {
      // Bình luận gốc: chèn đúng thứ tự DB (is_pinned DESC, created_at DESC): sau các tin đã ghim, trước tin mới hơn cùng nhóm
      const insertAt = list.findIndex((c) => !c.is_pinned);
      list.splice(insertAt === -1 ? list.length : insertAt, 0, row);
    }
    State.commentAll = list;
    renderCommentList();
  }

  // Xoá bình luận anime real-time (kèm các reply con — do ON DELETE CASCADE phía DB)
  function onDeleteAnimeComment(id) {
    if (!id) return;
    const before = (State.commentAll || []).length;
    State.commentAll = (State.commentAll || []).filter((c) => c && String(c.id) !== String(id) && String(c.parent_id || '') !== String(id));
    if (State.commentAll.length === before) return;
    renderCommentList();
  }

  // Đóng channel realtime bình luận anime khi đóng modal
  function teardownAnimeCommentsRealtime() {
    if (State.supabase && State.animeRT) {
      State.supabase.removeChannel(State.animeRT);
      State.animeRT = null;
    }
  }

  // Tự giãn ô nhập (chat/comment) theo nội dung.
  // - Ô nhập chat (#chatBox): tối đa 4 dòng gọn rồi cuộn nội bộ
  // - Ô nhập bình luận anime (#commentBox): tối đa 11 dòng rồi cuộn nội bộ
  function autoResizeComposer(box) {
    if (!box) return;
    // Panel đang display:none (chưa mở): getClientRects rỗng — xoá chiều cao inline để
    // lần mở sau không giữ chiều cao cũ gây hở khoảng trống dưới ô nhập.
    if (!box.getClientRects || !box.getClientRects().length) { box.style.height = 'auto'; return; }
    const cs = getComputedStyle(box);
    const lineH = parseFloat(cs.lineHeight) || 21;          // px mỗi dòng
    const maxLines = box.id === 'chatBox' ? 4 : 11;          // chat: 4 dòng gọn; bình luận: 11 dòng
    const maxH = Math.round(lineH * maxLines);               // giới hạn số dòng
    box.style.height = 'auto';
    box.style.height = Math.min(box.scrollHeight, maxH) + 'px';
    box.style.overflowY = box.scrollHeight > maxH ? 'auto' : 'hidden';
  }

  // Bỏ [quote]...[/quote] cũ trong nội dung (tránh quote lồng nhau hỏng cấu trúc)
  function stripQuotes(src) {
    return String(src || '').replace(/\[quote\][\s\S]*?\[\/quote\]/gi, '').trim();
  }

  // Hiển thị preview trích dẫn chỉ đọc phía trên ô nhập.
  // Quote KHÔNG được nhét vào textarea → người dùng (kể cả admin) không thể sửa nội dung quote.
  function renderQuotePreview(prevId, contentId, quote) {
    const wrap = $(prevId);
    const body = $(contentId);
    if (!wrap || !body) return;
    if (!quote || !quote.text) {
      wrap.classList.add('hidden');
      body.textContent = '';
      return;
    }
    const authorLine = quote.author ? quote.author + ':\n' : '';
    body.textContent = authorLine + quote.text;
    wrap.classList.remove('hidden');
  }

  function clearCommentQuote() {
    State.commentQuote = null;
    renderQuotePreview('#commentQuotePreview', '#commentQuotePreviewContent', null);
  }

  function clearChatQuote() {
    State.chatQuote = null;
    renderQuotePreview('#chatQuotePreview', '#chatQuotePreviewContent', null);
  }

  // Nút "❝ Trả lời" trong Chat All: hiển thị trích dẫn chỉ đọc phía trên ô nhập chat
  function quoteIntoChat(author, src) {
    const box = $('#chatBox');
    if (!box) return;
    State.chatQuote = { author: author || '', text: stripQuotes(src) };
    renderQuotePreview('#chatQuotePreview', '#chatQuotePreviewContent', State.chatQuote);
    box.focus();
    autoResizeComposer(box);
  }

  // Nút "❝ Trả lời" trong bình luận anime: hiển thị trích dẫn chỉ đọc phía trên ô nhập bình luận
  function quoteIntoComment(author, src) {
    const box = $('#commentBox');
    if (!box) return;
    State.commentQuote = { author: author || '', text: stripQuotes(src) };
    renderQuotePreview('#commentQuotePreview', '#commentQuotePreviewContent', State.commentQuote);
    box.focus();
    autoResizeComposer(box);
  }

  // Ghép nội dung trích dẫn (đang hiển thị dạng chỉ đọc) vào nội dung gửi đi
  // → Quote luôn được gắn vào đầu, kể cả khi người dùng không gõ thêm gì.
  function buildQuotedContent(quote, content) {
    if (!quote || !quote.text) return content;
    const quoteBlock = '[quote]' + (quote.author ? quote.author + ':\n' : '') + quote.text + '[/quote]\n\n';
    return quoteBlock + (content || '');
  }

  /* ── Reply threading: bật/tắt trạng thái "đang trả lời bình luận X" ── */
  /* Di chuyển composer về vị trí gốc (trước #commentList trong .comment-section) */
  function restoreComposerHome() {
    const composer = $('#composer');
    const list = $('#commentList');
    /* Xoá highlight trên tất cả comment */
    document.querySelectorAll('.comment-item.reply-active').forEach((el) => el.classList.remove('reply-active'));
    if (!composer || !list) return;
    const section = list.closest('.comment-section');
    if (section && list.parentNode === section) {
      section.insertBefore(composer, list);
    }
  }

  function setReplyTo(id, author) {
    State.replyTo = { id: String(id), author: author || 'Ẩn danh' };
    const ind = $('#replyIndicator');
    const auth = $('#replyIndicatorAuthor');
    if (ind) ind.classList.remove('hidden');
    if (auth) auth.textContent = State.replyTo.author;
    /* ── Inline: di chuyển composer vào ngay bên trong comment đang trả lời ── */
    restoreComposerHome(); /* về vị trí gốc trước (phòng đang reply comment khác) */
    const commentEl = document.querySelector('.comment-item[data-id="' + String(id) + '"]');
    const composer = $('#composer');
    if (commentEl && composer) {
      commentEl.appendChild(composer);
      /* Đánh dấu comment đang được reply để CSS highlight */
      commentEl.classList.add('reply-active');
    }
    const box = $('#commentBox');
    if (box) box.focus();
  }

  function cancelReply() {
    State.replyTo = null;
    const ind = $('#replyIndicator');
    if (ind) ind.classList.add('hidden');
    restoreComposerHome(); // đưa composer về vị trí gốc + xoá highlight
  }

  // Bật/tắt "Xem thêm / Thu gọn" cho bình luận & tin nhắn dài
  function toggleLongText(btn) {
    const wrap = btn.closest('.long-text');
    if (!wrap) return;
    const expanded = wrap.getAttribute('data-expanded') === 'true';
    wrap.setAttribute('data-expanded', expanded ? 'false' : 'true');
    btn.textContent = expanded ? 'Xem thêm ▾' : 'Thu gọn ▴';
  }

  // Render 1 tin chat chung dạng bong bóng; nếu có anime_id → thêm nhãn phim
  function chatHTML(c, animeMap) {
    const anime = animeMap[String(c.anime_id)] || null;
    const isPinned = !!c.is_pinned;
    const author = c.author_name || 'Ẩn danh';
    // Bong bóng của mình (căn phải): khách → khớp tên đang nhập ở ô chat
    // (đã tự điền lại từ localStorage lần trước); thành viên → khớp nickname
    const ownAuthor = State.isLoggedIn
      ? (State.nickname || (State.adminEmail ? State.adminEmail.split('@')[0] : '') || '').trim().toLowerCase()
      : (($('#chatAuthor') && $('#chatAuthor').value.trim().toLowerCase()) || '');
    const isOwn = !!ownAuthor && String(author).trim().toLowerCase() === ownAuthor;
    let actions =
      '<div class="comment-actions">' +
        '<button class="comment-action-btn" data-quote-src="' + esc(c.content) + '" data-quote-author="' + esc(author) + '" title="Trả lời bằng trích dẫn">❝ Trả lời</button>';
    if (State.isAdmin) {
      actions +=
          '<button class="comment-action-btn" data-cact2="pin" data-id="' + esc(c.id) + '" title="' + (isPinned ? 'Bỏ ghim' : 'Ghim') + '">' + (isPinned ? '📌 Ghim' : '📍 Ghim') + '</button>' +
          '<button class="comment-action-btn danger" data-cact2="del" data-id="' + esc(c.id) + '" title="Xóa">🗑</button>';
    }
    actions += '</div>';
    const tag = anime
      ? '<a href="#" class="chat-anime-tag" data-anime-id="' + esc(anime.id) + '" title="Mở chi tiết ' + esc(anime.title) + '">🎬 ' + esc(anime.title) + '</a>'
      : '<span class="chat-anime-tag chat-general">💬 Chat All</span>';
    // Bấm tên tác giả → mở list công khai ?u=username (như bình luận).
    // Tên không map được thành username (khách, tên cũ...) → giữ span thường.
    const chatAuthorU = authorToUsername(author);
    const chatAuthorHTML = chatAuthorU
      ? '<button type="button" class="chat-bubble-author author-list-link" data-author-list="' + esc(chatAuthorU) + '" title="Mở list anime của ' + esc(chatAuthorU) + '">' + esc(author) + '</button>'
      : '<span class="chat-bubble-author">' + esc(author) + '</span>';
    // Nội dung dài > 400 ký tự → thu gọn + nút xem thêm / thu gọn lại
    const bodyHtml = renderRichText(c.content);
    const bodyInner = '<div class="comment-body chat-bubble-body long-text-body">' + bodyHtml + '</div>';
    const body = String(c.content || '').length > 400
      ? '<div class="long-text" data-expanded="false">' + bodyInner + '<button type="button" class="long-text-toggle">Xem thêm ▾</button></div>'
      : bodyInner;
    return (
      '<div class="chat-bubble-row' + (isOwn ? ' own' : '') + '" data-id="' + esc(c.id) + '">' +
        '<div class="chat-bubble' + (isPinned ? ' pinned' : '') + '">' +
          '<div class="chat-bubble-head">' +
            chatAuthorHTML +
            tag +
            (isPinned ? '<span class="pin-badge">📌 Đã ghim</span>' : '') +
            '<span class="chat-bubble-time">' + timeAgo(c.created_at) + '</span>' +
            actions +
          '</div>' +
          body +
        '</div>' +
      '</div>'
    );
  }

  // Rate limiting: chặn gửi liên tục trong 30s (dùng chung cho cả bình luận & chat)
  const COMMENT_RATE_MS = 30000; // 30 giây
  let _commentRateTimer = null;

  function clearCommentRateTimer() {
    if (_commentRateTimer) { clearInterval(_commentRateTimer); _commentRateTimer = null; }
  }

  // Bắt đầu đếm ngược hiển thị trên rateHint, tự dừng khi hết thời gian
  function startCommentCountdown(remainSec) {
    clearCommentRateTimer();
    const hint = $('#rateHint');
    let left = remainSec;
    const tick = () => {
      hint.textContent = left > 0 ? ('⏳ Chờ ' + left + 's nữa để gửi tiếp.') : '';
      if (left <= 0) clearCommentRateTimer();
      left--;
    };
    tick();
    _commentRateTimer = setInterval(tick, 1000);
  }

  function enforceRateLimit() {
    const now = Date.now();
    const diff = now - State.lastCommentAt;
    if (diff < COMMENT_RATE_MS) {
      const remain = Math.ceil((COMMENT_RATE_MS - diff) / 1000);
      startCommentCountdown(remain);
      return false;
    }
    clearCommentRateTimer();
    $('#rateHint').textContent = '';
    return true;
  }

  function newCaptcha() {
    const a = 1 + Math.floor(Math.random() * 9);
    const b = 1 + Math.floor(Math.random() * 9);
    State.captcha = { a, b, result: a + b };
    $('#captchaQ').textContent = a + ' + ' + b + ' = ?';
    $('#captchaInput').value = '';
  }

  function newChatCaptcha() {
    const a = 1 + Math.floor(Math.random() * 9);
    const b = 1 + Math.floor(Math.random() * 9);
    State.chatCaptcha = { a, b, result: a + b };
    $('#chatCaptchaQ').textContent = a + ' + ' + b + ' = ?';
    $('#chatCaptchaInput').value = '';
  }

  async function submitComment() {
    const anime = State.currentAnime;
    if (!anime) return;
    if (!State.supabase) { toast('Hệ thống chưa sẵn sàng.', 'error'); return; }
    const loggedIn = State.isLoggedIn;
    const author = loggedIn
      ? (State.nickname || (State.adminEmail ? State.adminEmail.split('@')[0] : '') || 'Thành viên')
      : $('#commentAuthor').value.trim();
    const content = $('#commentBox').value.trim();
    if (loggedIn && !State.nickname && !State.adminEmail) {
      toast('Không xác định được tên tài khoản. Vui lòng đăng nhập lại.', 'warning'); return;
    }
    if (!author) { toast('Vui lòng nhập tên hiển thị.', 'warning'); return; }
    // Cho phép gửi nếu có trích dẫn chỉ đọc (tương đương hành vi cũ: quote nằm trong textarea)
    if (!content && !(State.commentQuote && State.commentQuote.text)) { toast('Vui lòng nhập nội dung bình luận.', 'warning'); return; }
    if (!loggedIn && author) saveGuestName(author); // khách: nhớ tên để lần sau nhận diện lại tin của mình
    if (!enforceRateLimit()) return;
    if (!loggedIn) {
      const captchaVal = parseInt($('#captchaInput').value, 10);
      if (isNaN(captchaVal) || captchaVal !== State.captcha.result) {
        toast('Sai kết quả captcha. Thử lại.', 'error');
        newCaptcha();
        return;
      }
    }
    const btn = $('#submitCommentBtn');
    btn.disabled = true;
    // Quote chỉ đọc: gắn [quote]...[/quote] từ preview (user không thể sửa nội dung quote)
    const quoted = buildQuotedContent(State.commentQuote, content);
    const safeContent = filterBadWords(quoted).slice(0, 3000);
    // Reply threading: nếu đang ở trạng thái "trả lời bình luận X" thì gắn parent_id
    const parentId = State.replyTo ? State.replyTo.id : null;
    const { error } = await State.supabase
      .from('comments')
      .insert({ anime_id: anime.id, parent_id: parentId, author_name: author.slice(0, 60), content: safeContent, is_pinned: false });
    btn.disabled = false;
    if (error) {
      toast('Không gửi được bình luận: ' + error.message, 'error', 5000);
      return;
    }
    State.lastCommentAt = Date.now();
    cancelReply(); // thoát trạng thái trả lời đang hiển thị trên composer
    clearCommentQuote(); // bỏ trích dẫn chỉ đọc sau khi gửi
    $('#commentBox').value = '';
    autoResizeComposer($('#commentBox'));
    newCaptcha();
    toast('Đã gửi bình luận ✅', 'success');
    loadComments(anime.id);
  }

  const CHAT_RATE_MS = 30000; // 30 giây
  let _chatRateTimer = null;

  function clearChatRateTimer() {
    if (_chatRateTimer) { clearInterval(_chatRateTimer); _chatRateTimer = null; }
  }

  function startChatCountdown(remainSec) {
    clearChatRateTimer();
    const hint = $('#chatRateHint');
    let left = remainSec;
    const tick = () => {
      hint.textContent = left > 0 ? ('⏳ Chờ ' + left + 's nữa để gửi tiếp.') : '';
      if (left <= 0) clearChatRateTimer();
      left--;
    };
    tick();
    _chatRateTimer = setInterval(tick, 1000);
  }

  // Gửi tin nhắn chat chung (anime_id = null)
  function enforceChatRateLimit() {
    const now = Date.now();
    const diff = now - State.lastChatAt;
    if (diff < CHAT_RATE_MS) {
      const remain = Math.ceil((CHAT_RATE_MS - diff) / 1000);
      startChatCountdown(remain);
      return false;
    }
    clearChatRateTimer();
    $('#chatRateHint').textContent = '';
    return true;
  }

  async function submitChat() {
    if (!State.supabase) { toast('Hệ thống chưa sẵn sàng.', 'error'); return; }
    const loggedIn = State.isLoggedIn;
    const author = loggedIn
      ? (State.nickname || (State.adminEmail ? State.adminEmail.split('@')[0] : '') || 'Thành viên')
      : $('#chatAuthor').value.trim();
    const content = $('#chatBox').value.trim();
    if (loggedIn && !State.nickname && !State.adminEmail) {
      toast('Không xác định được tên tài khoản. Vui lòng đăng nhập lại.', 'warning'); return;
    }
    if (!author) { toast('Vui lòng nhập tên hiển thị.', 'warning'); return; }
    // Cho phép gửi nếu có trích dẫn chỉ đọc (tương đương hành vi cũ: quote nằm trong textarea)
    if (!content && !(State.chatQuote && State.chatQuote.text)) { toast('Vui lòng nhập nội dung chat.', 'warning'); return; }
    if (!loggedIn && author) saveGuestName(author); // khách: nhớ tên để lần sau nhận diện lại tin của mình
    if (!enforceChatRateLimit()) return;
    if (!loggedIn) {
      const captchaVal = parseInt($('#chatCaptchaInput').value, 10);
      if (isNaN(captchaVal) || captchaVal !== State.chatCaptcha.result) {
        toast('Sai kết quả captcha. Thử lại.', 'error');
        newChatCaptcha();
        return;
      }
    }
    const btn = $('#chatSendBtn');
    btn.disabled = true;
    // Quote chỉ đọc: gắn [quote]...[/quote] từ preview (user không thể sửa nội dung quote)
    const quoted = buildQuotedContent(State.chatQuote, content);
    const safeContent = filterBadWords(quoted).slice(0, 3000);
    const { error } = await State.supabase
      .from('comments')
      .insert({ anime_id: null, author_name: author.slice(0, 60), content: safeContent, is_pinned: false });
    btn.disabled = false;
    if (error) {
      toast('Không gửi được tin nhắn: ' + error.message, 'error', 5000);
      return;
    }
    State.lastChatAt = Date.now();
    clearChatQuote(); // bỏ trích dẫn chỉ đọc sau khi gửi
    $('#chatBox').value = '';
    autoResizeComposer($('#chatBox'));
    newChatCaptcha();
    toast('Đã gửi tin nhắn 💬', 'success');
    loadGlobalChat();
    scrollChatToBottom();
  }

  // Xử lý pin/delete (admin)
  async function handleCommentAction(act, id) {
    if (!State.isAdmin) return;
    if (act === 'del') {
      const { error } = await State.supabase.from('comments').delete().eq('id', id);
      if (error) { toast('Xóa thất bại: ' + error.message, 'error'); return; }
      toast('Đã xóa bình luận.', 'success');
    } else if (act === 'pin') {
      const item = document.querySelector('.comment-item[data-id="' + id + '"]');
      const isPinnedNow = item ? item.classList.contains('pinned') : false;
      const { error } = await State.supabase.from('comments').update({ is_pinned: !isPinnedNow }).eq('id', id);
      if (error) { toast('Ghim thất bại: ' + error.message, 'error'); return; }
      toast(isPinnedNow ? 'Đã bỏ ghim.' : 'Đã ghim 📌', 'success');
    }
    if (State.currentAnime) loadComments(State.currentAnime.id);
  }

  // Xử lý pin/delete trong chat chung (admin)
  async function handleChatAdminAction(act, id) {
    if (!State.isAdmin) return;
    if (act === 'del') {
      if (!confirm('Xóa tin nhắn này?')) return;
      const { error } = await State.supabase.from('comments').delete().eq('id', id);
      if (error) { toast('Xóa thất bại: ' + error.message, 'error'); return; }
      toast('Đã xóa tin nhắn.', 'success');
      loadGlobalChat();
      if (State.currentAnime) loadComments(State.currentAnime.id);
    } else if (act === 'pin') {
      const row = document.querySelector('.chat-bubble-row[data-id="' + id + '"]');
      const bubble = row ? row.querySelector('.chat-bubble') : null;
      const isPinnedNow = bubble ? bubble.classList.contains('pinned') : false;
      const { error } = await State.supabase.from('comments').update({ is_pinned: !isPinnedNow }).eq('id', id);
      if (error) { toast('Ghim thất bại: ' + error.message, 'error'); return; }
      toast(isPinnedNow ? 'Đã bỏ ghim.' : 'Đã ghim 📌', 'success');
      loadGlobalChat();
      if (State.currentAnime) loadComments(State.currentAnime.id);
    }
  }

  /* ──────────────────────────────────────────────────────
     12. CLOUDINARY UNSIGNED UPLOAD (ảnh bình luận)
     ────────────────────────────────────────────────────── */
  async function uploadImageToCloudinary(file) {
    // Kiểm tra loại file
    if (!file.type || !file.type.startsWith('image/')) {
      throw new Error('Chỉ chấp nhận file ảnh (image/*).');
    }
    // Kiểm tra dung lượng <= 10MB
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('Ảnh tối đa 10MB.');
    }
    const form = new FormData();
    form.append('file', file);
    form.append('upload_preset', State.config.CLOUDINARY_UPLOAD_PRESET);
    form.append('cloud_name', State.config.CLOUDINARY_CLOUD_NAME);
    const res = await fetch(State.config.CLOUDINARY_UPLOAD_URL, { method: 'POST', body: form });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error('Upload Cloudinary thất bại (' + res.status + ') ' + txt.slice(0, 120));
    }
    const data = await res.json();
    return data; // chứa secure_url, etc.
  }

  async function handleImageUpload() {
    const input = $('#uploadImgInput');
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const result = await uploadImageToCloudinary(file);
      const url = result.secure_url || result.url;
      if (!url) throw new Error('Không lấy được URL ảnh.');
      insertAtCursor($('#commentBox'), '![' + esc(file.name || 'ảnh') + '](' + esc(url) + ')');
      toast('Đã tải ảnh lên Cloudinary ✅', 'success');
    } catch (err) {
      toast('Lỗi tải ảnh: ' + err.message, 'error', 5000);
    }
    input.value = '';
  }

  // Toolbar soạn thảo: chèn BBCode/Markdown vào textarea
  function applyFormat(fmt) {
    applyFormatTo($('#commentBox'), fmt);
  }

  function applyFormatTo(box, fmt) {
    if (!box) return;
    const start = box.selectionStart != null ? box.selectionStart : box.value.length;
    const end = box.selectionEnd != null ? box.selectionEnd : start;
    const selected = box.value.slice(start, end) || 'văn bản';
    let insert;
    let pos = start;
    switch (fmt) {
      case 'bold': insert = '**' + selected + '**'; break;
      case 'italic': insert = '*' + selected + '*'; break;
      case 'underline': insert = '<u>' + selected + '</u>'; break;
      case 'strike': insert = '~~' + selected + '~~'; break;
      case 'quote': insert = '[quote]' + selected + '[/quote]'; break;
      case 'code': insert = '[code]' + selected + '[/code]'; break;
      case 'link': {
        const url = prompt('Nhập URL:', 'https://');
        if (!url) return;
        insert = '[' + selected + '](' + url + ')';
        break;
      }
      case 'image': {
        const url = prompt('Nhập URL ảnh:', 'https://');
        if (!url) return;
        insert = '![' + selected + '](' + url + ')';
        break;
      }
      default: return;
    }
    box.value = box.value.slice(0, start) + insert + box.value.slice(end);
    pos = start + insert.length;
    box.focus();
    box.setSelectionRange(pos, pos);
    autoResizeComposer(box);
  }

  /* ──────────────────────────────────────────────────────
     PASTE THÔNG MINH: URL → link, URL ảnh → ảnh, file ảnh → upload
     ────────────────────────────────────────────────────── */
  // Chèn text vào vị trí con trỏ trong textarea
  function insertAtCursor(box, text) {
    if (!box) return;
    const start = box.selectionStart != null ? box.selectionStart : box.value.length;
    const end = box.selectionEnd != null ? box.selectionEnd : start;
    box.value = box.value.slice(0, start) + text + box.value.slice(end);
    const pos = start + text.length;
    box.focus();
    box.setSelectionRange(pos, pos);
    autoResizeComposer(box);
  }

  function isLikelyUrl(s) {
    try {
      const u = new URL(s);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (_e) { return false; }
  }

  const IMG_URL_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)(\?[^\s]*)?$/i;

  // Xử lý khi người dùng paste vào ô nhập (cả bình luận lẫn chat)
  function onSmartPaste(e, box) {
    const cd = e.clipboardData;
    if (!cd) return;
    // 1) Paste file ảnh từ clipboard (vd: chụp màn hình, sao chép ảnh) → tự upload
    const items = Array.from(cd.items || []);
    const imageFile = items
      .map((it) => (it.kind === 'file' ? it.getAsFile() : null))
      .find((f) => f && f.type && f.type.startsWith('image/'));
    if (imageFile) {
      e.preventDefault();
      smartUploadImage(imageFile, box);
      return;
    }
    // 2) Paste text: nếu là URL → tự chuyển thành link / ảnh
    const text = (cd.getData('text/plain') || '').trim();
    if (!text) return;
    if (isLikelyUrl(text)) {
      e.preventDefault();
      const isImg = IMG_URL_RE.test(text);
      const md = isImg ? '![' + text + '](' + text + ')' : '[' + text + '](' + text + ')';
      insertAtCursor(box, md);
      toast(isImg ? 'Đã chèn ảnh từ link ✅' : 'Đã chèn link ✅', 'success');
    }
  }

  // Tự upload ảnh dán (paste) lên Cloudinary rồi chèn markdown ảnh
  async function smartUploadImage(file, box) {
    try {
      const result = await uploadImageToCloudinary(file);
      const url = result.secure_url || result.url;
      if (!url) throw new Error('Không lấy được URL ảnh.');
      const md = '![' + esc(file.name || 'ảnh') + '](' + esc(url) + ')';
      insertAtCursor(box, md);
      toast('Đã tải ảnh lên Cloudinary ✅', 'success');
    } catch (err) {
      toast('Lỗi tải ảnh: ' + err.message, 'error', 5000);
    }
  }

  /* ──────────────────────────────────────────────────────
     13. AUTH — ĐĂNG NHẬP/ĐĂNG XUẤT ADMIN
     ────────────────────────────────────────────────────── */
  function updateLoginUI() {
    const icon = $('#loginBtnIcon');
    const adminBtn = $('#adminBtn');
    const addBtn = $('#headerAddAnimeBtn');
    if (State.isLoggedIn) {
      icon.textContent = State.isAdmin ? '🔑' : '👤';
      adminBtn.classList.toggle('hidden', !State.isAdmin);
      // Nút ➕ Thêm anime: CHỈ thành viên (admin có nút 🛠️ Quản trị riêng)
      if (addBtn) addBtn.classList.toggle('hidden', State.isAdmin);
    } else {
      icon.textContent = '👤';
      adminBtn.classList.add('hidden');
      if (addBtn) addBtn.classList.add('hidden');
    }
  }

  $('#loginBtn').addEventListener('click', () => {
    if (State.isLoggedIn) {
      openAccountModal(); // đã login → menu Tài khoản (list của tôi + cài đặt)
    } else {
      openModal('loginModal');
    }
  });

  // (Nút 🔄 "Tải lại" đã ẨN — mỗi lần mở/tải lại trang web tự check phiên bản
  // 60s/lần qua khối auto-check trong init(). Giữ element ẩn trong HTML để
  // $('#refreshBtn') không null nếu code khác còn trỏ tới.)

  async function handleLogin(e) {
    e.preventDefault();
    const email = $('#loginEmail').value.trim();
    const password = $('#loginPassword').value;
    const errEl = $('#loginError');
    errEl.classList.add('hidden');
    if (!email || !password) {
      errEl.textContent = 'Vui lòng nhập đầy đủ email và mật khẩu.';
      errEl.classList.remove('hidden');
      return;
    }
    const btn = $('#loginSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Đang đăng nhập...';
    const { data, error } = await State.supabase.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    btn.textContent = 'Đăng nhập';
    if (error) {
      errEl.textContent = 'Sai email/mật khẩu hoặc tài khoản không tồn tại.';
      errEl.classList.remove('hidden');
      return;
    }
    const user = data && data.user;
    const meta = (user && user.app_metadata) || {};
    State.isLoggedIn = true;
    State.adminEmail = user.email;
    State.isAdmin = meta.is_admin === 'true' || meta.is_admin === true;
    const nm = (user.user_metadata || {}).nickname;
    State.nickname = (nm && String(nm).trim()) || (user.email || '').split('@')[0] || '';
    closeModal('loginModal');
    applyAuthState();
    await loadMyListData(); // nạp profile + states riêng (?u= + điểm của mình)
    renderAnimeGrid();      // vẽ lại card với điểm riêng của mình
    // Vừa login mà đang mở ?u= trùng username của mình → chuyển sang "list của tôi"
    // (được phép chỉnh sửa — trước đó là chỉ-xem vì chưa login).
    if (State.listOwner && State.listOwner === State.myUsername) await showListView(State.myUsername);
    if (State.isAdmin) {
      toast('Đăng nhập Admin thành công 🎉', 'success');
      renderAdminAnimeList();
      renderAdminSongList();
      renderAdminCommentList();
    } else {
      toast('Đăng nhập thành công 🎉', 'success');
    }
  }

  async function handleLogout(silent) {
    if (State.supabase) await State.supabase.auth.signOut();
    State.isAdmin = false;
    State.isLoggedIn = false;
    State.adminEmail = '';
    State.nickname = '';
    State.myUid = ''; State.myUsername = ''; State.myProfile = null; State.myStates = {};
    applyAuthState();
    // Đang xem list của mình → về list admin; đang xem list user khác (?u=) thì
    // giữ nguyên (vẫn xem được nếu list đó public).
    if (State.listMode === 'mine') await showListView('');
    else renderAnimeGrid();
    if (!silent) toast('Đã đăng xuất.', 'info');
    closeModal('loginModal');
    closeModal('adminModal');
    closeModal('accountModal');
  }

  /* ── MENU TÀI KHOẢN: list của tôi + đổi TÊN DUY NHẤT + đổi pass + công khai
     + backup/restore + trang chủ mặc định + đăng xuất ──────────────────────
     - Đổi pass: auth.updateUser({password}) — user tự đổi pass.
     - Admin reset pass user = làm trong Dashboard (không dùng service_role ở web). */
  function openAccountModal() {
    if (!State.isLoggedIn) { openModal('loginModal'); return; }
    const hello = $('#accountHello');
    if (hello) hello.textContent = 'Chào ' + (State.myUsername || State.nickname || 'bạn') +
      ' — ' + (State.adminEmail || '—') + (State.isAdmin ? ' · Admin' : '');
    // 1 admin duy nhất: admin KHÔNG có link list riêng — trang chủ đã là list admin.
    // Ẩn các mục list (nút list/link công khai/trang chủ) khi là admin.
    const hideForAdmin = (id, hide) => { const el = document.getElementById(id); if (el) { const f = el.closest('.field') || el; f.classList.toggle('hidden', !!hide); } };
    hideForAdmin('accountMyListBtn', State.isAdmin);
    hideForAdmin('accountMyLink', State.isAdmin);
    hideForAdmin('accountHome', State.isAdmin);
    const nm = $('#accountName');
    if (nm) nm.value = State.myUsername || State.nickname || '';
    const link = $('#accountMyLink');
    if (link) link.value = State.myUsername ? myListShareURL(State.myUsername) : '(chưa có username — nhập tên ở ô trên rồi bấm "Đổi tên")';
    const pub = $('#accountPublic');
    if (pub) pub.checked = !!(State.myProfile && State.myProfile.is_public);
    const home = $('#accountHome');
    if (home) home.value = readHomeDefault();
    const perr = $('#accountPassError');
    if (perr) perr.classList.add('hidden');
    const p1 = $('#accountPass1'); if (p1) p1.value = '';
    const p2 = $('#accountPass2'); if (p2) p2.value = '';
    openModal('accountModal');
  }
  // ĐỔI TÊN DUY NHẤT: một tên vừa là tên hiển thị chat/bình luận (metadata
  // nickname), vừa là username (slug) của link list ?u= (bảng profiles).
  async function applyUnifiedRename(rawName) {
    if (!State.supabase || !State.isLoggedIn || !State.myUid) {
      toast('Đăng nhập để đổi tên.', 'warning');
      return false;
    }
    const slug = slugifyUsername(rawName);
    if (slug.length < 3) {
      toast('Tên phải từ 3 ký tự: chỉ dùng chữ thường a–z, số và dấu _ (vd: nguyen_van).', 'warning', 4500);
      return false;
    }
    if (slug === State.myUsername && slug === State.nickname) {
      toast('Tên không thay đổi.', 'info');
      return false;
    }
    let err = null;
    if (State.myProfile) {
      const res = await State.supabase.from('profiles')
        .update({ username: slug, display_name: slug, updated_at: new Date().toISOString() })
        .eq('user_id', State.myUid);
      err = res.error;
    } else {
      // Chưa có profiles → tạo own row (RLS profiles_owner_write cho phép)
      const res = await State.supabase.from('profiles')
        .insert({ user_id: State.myUid, username: slug, display_name: slug });
      err = res.error;
    }
    if (err) {
      const msg = String(err.message || '');
      if (/duplicate|23505/i.test(msg)) toast('Username "' + slug + '" đã có người dùng — thử tên khác.', 'error', 5000);
      else toast('Không đổi được tên: ' + msg, 'error', 5000);
      return false;
    }
    // metadata nickname → tên chat/bình luận (lỗi phụ không chặn)
    const m = await State.supabase.auth.updateUser({ data: { nickname: slug } });
    if (m.error) console.warn('nickname metadata:', m.error.message);
    State.nickname = slug;
    State.myUsername = slug;
    if (State.myProfile) { State.myProfile.username = slug; State.myProfile.display_name = slug; }
    else State.myProfile = { user_id: State.myUid, username: slug, display_name: slug, is_public: false };
    applyAuthState();
    // Đang xem "list của tôi" → cập nhật luôn brand {user}Anime + URL ?u=
    if (State.listMode === 'mine') {
      State.listOwner = slug;
      State.viewingUser = slug;
      updateBrand(); syncViewURL();
    }
    const link = $('#accountMyLink');
    if (link) link.value = myListShareURL(slug);
    const nmEl = $('#accountName');
    if (nmEl && nmEl.value !== slug) nmEl.value = slug;
    toast('Đã đổi tên thành "' + slug + '" ✅ — link list: ' + myListShareURL(slug), 'success', 5000);
    return true;
  }
  async function handleAccountRename() {
    await applyUnifiedRename(($('#accountName') || {}).value || '');
  }
  async function handleAccountPass() {
    const p1 = String(($('#accountPass1') || {}).value || '');
    const p2 = String(($('#accountPass2') || {}).value || '');
    const errEl = $('#accountPassError');
    const fail = (m) => { errEl.textContent = m; errEl.classList.remove('hidden'); };
    errEl.classList.add('hidden');
    if (p1.length < 6) return fail('Mật khẩu mới phải ≥ 6 ký tự.');
    if (p1 !== p2) return fail('Nhập lại mật khẩu chưa khớp.');
    const btn = $('#accountPassBtn');
    btn.disabled = true; btn.textContent = 'Đang đổi...';
    const { error } = await State.supabase.auth.updateUser({ password: p1 });
    btn.disabled = false; btn.textContent = 'Đổi mật khẩu';
    if (error) return fail('Không đổi được mật khẩu: ' + error.message);
    $('#accountPass1').value = ''; $('#accountPass2').value = '';
    toast('Đổi mật khẩu thành công ✅', 'success');
  }
  async function handleAccountPublic() {
    if (!State.myUid || !State.myProfile) { toast('Chưa có profiles — nhờ admin tạo username cho bạn.', 'warning'); return; }
    const v = $('#accountPublic').checked;
    const { error } = await State.supabase
      .from('profiles').update({ is_public: v }).eq('user_id', State.myUid);
    if (error) { toast('Không đổi được: ' + error.message, 'error', 5000); $('#accountPublic').checked = !v; return; }
    State.myProfile.is_public = v;
    toast(v ? 'Đã CÔNG KHAI list.' : 'Đã ẨN list.', 'success');
  }

  /* ── BACKUP / RESTORE MY LIST ────────────────────────────────────────────
     Backup JSON versioned; restore vào acc ĐANG login (RLS đảm bảo).
     Xem list: qua showListView() — lưới card chính, không còn modal. */
  const MYLIST_BACKUP_VERSION = 1;

  function backupMyList() {
    if (!State.isLoggedIn || !State.myUid) { toast('Dang nhap de backup.', 'warning'); return; }
    const states = Object.values(State.myStates || {});
    const byId = {};
    (State.animes || []).forEach((a) => { byId[String(a.id)] = a; });
    const payload = {
      app: 'kullanime-mylist', version: MYLIST_BACKUP_VERSION,
      username: State.myUsername || '', exported_at: new Date().toISOString(),
      states: states.map((s) => {
        const a = byId[String(s.anime_id)] || {};
        return {
          anime_id: s.anime_id, title: a.title || '',
          my_rating: s.my_rating, my_status: s.my_status,
          watched_episodes: s.watched_episodes, watch_count: s.watch_count,
          watch_dates: s.watch_dates
        };
      })
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'mylist-' + (State.myUsername || 'user') + '-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Da xuat backup (' + payload.states.length + ' anime).', 'success');
  }
  async function restoreMyListFile(file) {
    if (!State.isLoggedIn || !State.myUid) { toast('Dang nhap de restore.', 'warning'); return; }
    let payload;
    try { payload = JSON.parse(await file.text()); }
    catch (_e) { toast('File khong phai JSON hop le.', 'error'); return; }
    if (!payload || payload.app !== 'kullanime-mylist' || !Array.isArray(payload.states)) {
      toast('File khong phai backup My List.', 'error');
      return;
    }
    const known = new Set((State.animes || []).map((a) => String(a.id)));
    const rows = [];
    let skipped = 0;
    payload.states.forEach((s) => {
      if (!s || !s.anime_id || !known.has(String(s.anime_id))) { skipped++; return; }
      rows.push({
        user_id: State.myUid, anime_id: s.anime_id,
        my_rating: Math.max(0, Math.min(10, Number(s.my_rating) || 0)),
        my_status: String(s.my_status || 'Chua xem').slice(0, 40),
        watched_episodes: Math.max(0, Number(s.watched_episodes) || 0),
        watch_count: Math.max(0, Number(s.watch_count) || 0),
        watch_dates: Array.isArray(s.watch_dates) ? s.watch_dates.slice(0, 50) : []
      });
    });
    if (!rows.length) { toast('Khong restore duoc dong nao.', 'warning'); return; }
    const res = await State.supabase.from('user_anime_states').upsert(rows, { onConflict: 'user_id,anime_id' });
    if (res.error) { toast('Restore loi: ' + res.error.message, 'error', 5000); return; }
    await loadMyListData();
    // Đang xem list của mình → tải lại list; còn không → vẽ lại lưới admin
    if (State.listMode !== 'admin' && State.listOwner) await showListView(State.listOwner);
    else renderAnimeGrid();
    toast('Da restore ' + rows.length + ' anime' + (skipped ? ' (bo qua ' + skipped + ').' : '.'), 'success');
  }

  // ✏️ Đổi tên trong composer chat/bình luận → cùng 1 tên duy nhất với link list
  function changeNickname() {
    if (!State.supabase || !State.isLoggedIn) return;
    const current = State.myUsername || State.nickname || '';
    const name = prompt('Nhập tên hiển thị mới (dùng cho chat, bình luận & link list — a-z, số, _):', current);
    if (name == null) return; // người dùng bấm Hủy
    applyUnifiedRename(name);
  }
  $('#commentRenameBtn').addEventListener('click', changeNickname);
  $('#chatRenameBtn').addEventListener('click', changeNickname);

  // Xóa các container admin khi đăng xuất
  function clearAdminLists() {
    $('#adminAnimeList').innerHTML = '';
    $('#adminSongList').innerHTML = '';
    $('#adminCommentList').innerHTML = '';
    State.adminSelectedAnime.clear();
    State.adminSelectedComments.clear();
  }

  /* ──────────────────────────────────────────────────────
     14. ADMIN PANEL — CRUD ANIME
     ────────────────────────────────────────────────────── */
  function renderAdminAnimeList() {
    const list = $('#adminAnimeList');
    if (!State.isAdmin) { list.innerHTML = ''; return; }
    if (State.animes.length === 0) {
      list.innerHTML = '<p class="empty-desc">Chưa có anime nào.</p>';
      return;
    }
    // Lọc theo từ khoá tìm kiếm
    const q = ($('#adminAnimeSearch') ? $('#adminAnimeSearch').value : '').trim().toLowerCase();
    let items = q ? State.animes.filter((a) => (a.title || '').toLowerCase().includes(q)) : State.animes.slice();
    // Sắp xếp
    const sortVal = $('#adminAnimeSort') ? $('#adminAnimeSort').value : 'newest';
    items.sort((a, b) => {
      if (sortVal === 'oldest') return (a.year || 0) - (b.year || 0) || String(a.title || '').localeCompare(String(b.title || ''));
      if (sortVal === 'title') return String(a.title || '').localeCompare(String(b.title || ''));
      // newest (mặc định): anime mới thêm vào gần nhất lên đầu; hoà nhau thì năm mới + tên A-Z
      return new Date(b.created_at || 0) - new Date(a.created_at || 0)
        || (b.year || 0) - (a.year || 0)
        || String(b.title || '').localeCompare(String(a.title || ''));
    });
    if (items.length === 0) {
      list.innerHTML = '<p class="empty-desc">Không có anime khớp.</p>';
      return;
    }
    list.innerHTML = items.map((a) => {
      const checked = State.adminSelectedAnime.has(String(a.id));
      const pending = a && a.is_approved === false;
      return (
        '<div class="admin-row' + (checked ? ' selected' : '') + '" data-id="' + esc(a.id) + '">' +
          '<input type="checkbox" class="admin-cb" data-cbid="' + esc(a.id) + '"' + (checked ? ' checked' : '') + ' />' +
        '<div class="admin-row-thumb">' + (a.poster_url ? '<img src="' + esc(a.poster_url) + '" alt="" onerror="this.remove()" />' : '🎞') + '</div>' +
          '<div class="admin-row-info">' +
            '<div class="admin-row-title">' + esc(a.title) + (pending ? ' <span class="pin-badge">Ch\u1edd duy\u1ec7t</span>' : '') + '</div>' +
            '<div class="admin-row-sub">' + esc(a.status || '') + ' \u00b7 \u2605 ' + (Number(a.rating) || 0).toFixed(1) + '</div>' +
        '</div>' +
          '<div class="admin-row-actions">' +
            (pending ? '<button class="mini-btn primary" data-apact="approve" data-id="' + esc(a.id) + '">Duy\u1ec7t</button>' : '') +
            '<button class="mini-btn primary" data-apact="edit" data-id="' + esc(a.id) + '">S\u1eeda</button>' +
            '<button class="mini-btn danger" data-apact="del" data-id="' + esc(a.id) + '">X\u00f3a</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');
    syncAdminBulkBar('anime');
  }

  function openAddAnimeForm() {
    resetAnimeForm();
    $('#animeFormTitle').textContent = '＋ Thêm anime';
    $('#af_id').value = '';
    openModal('animeFormModal');
  }

  function openEditAnimeForm(animeId) {
    const a = State.animes.find((x) => x.id === animeId);
    if (!a) return;
    resetAnimeForm();
    $('#animeFormTitle').textContent = '✏️ Sửa anime';
    $('#af_id').value = a.id;
    $('#af_title').value = a.title || '';
    $('#af_status').value = a.status || 'Đang chiếu';
    $('#af_rating').value = a.rating != null ? a.rating : 0;
    $('#af_year').value = a.year != null ? a.year : '';
    $('#af_studio').value = a.studio || '';
    $('#af_total_ep').value = a.total_episodes || 0;
    $('#af_watched_ep').value = a.watched_episodes || 0;
    $('#af_my_status').value = myStatusMeta(a.my_status).label;
    $('#af_my_rating').value = Math.max(0, Math.min(10, Math.round(Number(a.my_rating) || 0)));
    $('#af_poster').value = a.poster_url || '';
    $('#af_genres').value = (Array.isArray(a.genres) ? a.genres : []).join(', ');
    $('#af_tags').value = (Array.isArray(a.tags) ? a.tags : []).map((t) => (t && t.name) || '').join(', ');
    $('#af_synopsis').value = a.synopsis || '';
    // Thông tin bổ sung từ AniList
    $('#af_title_romaji').value = a.title_romaji || '';
    $('#af_title_native').value = a.title_native || '';
    $('#af_title_synonyms').value = cleanAltTitles(a.title_synonyms).join(', ');
    $('#af_start_date').value = a.start_date || '';
    $('#af_end_date').value = a.end_date || '';
    $('#af_season').value = a.season || '';
    $('#af_source').value = a.source || '';
    $('#af_hashtag').value = a.hashtag || '';
    $('#af_producers').value = (Array.isArray(a.producers) ? a.producers : []).join(', ');
    State.afLinks = Array.isArray(a.links) ? a.links : []; // giữ liên kết cũ khi sửa — auto-fill chỉ ghi đè nhóm ext
    renderLinkEditors(State.afLinks);
    renderSeiyuuEditors(Array.isArray(a.seiyuu) ? a.seiyuu : []);
    updatePosterPreview();
    openModal('animeFormModal');
  }

  function resetAnimeForm() {
    ['af_title', 'af_year', 'af_studio', 'af_poster', 'af_genres', 'af_tags', 'af_synopsis',
     'af_title_romaji', 'af_title_native', 'af_title_synonyms', 'af_start_date',
     'af_end_date', 'af_season', 'af_source', 'af_hashtag', 'af_producers'].forEach((id) => {
      $('#' + id).value = '';
    });
    $('#af_rating').value = 0;
    $('#af_total_ep').value = 0;
    $('#af_watched_ep').value = 0;
    $('#af_status').value = 'Đang chiếu';
    $('#af_my_status').value = 'Chưa xem';
    $('#af_my_rating').value = 0;
    State.afLinks = []; // form mới — chưa có liên kết (auto-fill AniList sẽ điền)
    renderLinkEditors([]);
    renderSeiyuuEditors([]);
    hi('jikanResults');
    $('#af_posterPreview').innerHTML = '';
  }

  function hi(sel) {
    const el = $('#' + sel);
    if (el) el.classList.add('hidden');
  }
  function show(sel) {
    const el = $('#' + sel);
    if (el) el.classList.remove('hidden');
  }

  function renderSeiyuuEditors(seiyuu) {
    const wrap = $('#afSeiyuuList');
    wrap.innerHTML = '';
    const arr = Array.isArray(seiyuu) && seiyuu.length ? seiyuu : [{ name: '', character: '', image: '', charImage: '' }];
    arr.forEach((s) => {
      const row = document.createElement('div');
      row.className = 'seiyuu-editor-row';
      row.innerHTML =
        '<input type="text" class="input" data-seiyuu="name" value="' + esc(s.name || '') + '" placeholder="Tên Seiyuu" />' +
        '<input type="text" class="input" data-seiyuu="character" value="' + esc(s.character || '') + '" placeholder="Nhân vật" />' +
        '<input type="text" class="input" data-seiyuu="image" value="' + esc(s.image || '') + '" placeholder="Ảnh Seiyuu URL" />' +
        '<input type="text" class="input" data-seiyuu="charImage" value="' + esc(s.charImage || '') + '" placeholder="Ảnh nhân vật URL" />' +
        '<button type="button" class="seiyuu-remove" title="Xóa" aria-label="Xóa seiyuu">✕</button>';
      row.querySelector('.seiyuu-remove').addEventListener('click', () => row.remove());
      wrap.appendChild(row);
    });
  }

  function collectSeiyuuFromEditors() {
    const out = [];
    $$('#afSeiyuuList .seiyuu-editor-row').forEach((row) => {
      const name = row.querySelector('[data-seiyuu="name"]').value.trim();
      const character = row.querySelector('[data-seiyuu="character"]').value.trim();
      const image = row.querySelector('[data-seiyuu="image"]').value.trim();
      const charImage = row.querySelector('[data-seiyuu="charImage"]').value.trim();
      if (name) out.push({ name, character, image, charImage });
    });
    return out;
  }

  /* ── Link editors trong form admin: 2 nhóm "Liên kết" (ext) và "Link khác" (other) ── */
  function linkKindOf(l) { return (l && l.kind === 'other') ? 'other' : 'ext'; } // dữ liệu cũ không có kind → mặc định ext

  function makeLinkEditorRow(l) {
    l = l || {};
    const row = document.createElement('div');
    row.className = 'seiyuu-editor-row';
    row.innerHTML =
      '<input type="text" class="input" data-link="site" value="' + esc(l.site || '') + '" placeholder="Tên hiển thị" />' +
      '<input type="text" class="input" data-link="url" value="' + esc(l.url || '') + '" placeholder="URL (https://...)" />' +
      '<button type="button" class="seiyuu-remove" title="Xóa" aria-label="Xóa link">✕</button>';
    row.querySelector('.seiyuu-remove').addEventListener('click', () => row.remove());
    return row;
  }

  function renderLinkEditors(links) {
    const extWrap = $('#afExtLinksList');
    const otherWrap = $('#afOtherLinksList');
    if (!extWrap || !otherWrap) return;
    extWrap.innerHTML = '';
    otherWrap.innerHTML = '';
    (Array.isArray(links) ? links : []).forEach((l) => {
      (linkKindOf(l) === 'other' ? otherWrap : extWrap).appendChild(makeLinkEditorRow(l));
    });
  }

  function collectLinksFromEditors() {
    const read = (wrapId, kind) => {
      const out = [];
      $$(wrapId + ' .seiyuu-editor-row').forEach((row) => {
        const site = row.querySelector('[data-link="site"]').value.trim();
        const url = row.querySelector('[data-link="url"]').value.trim();
        if (!url) return; // dòng không có URL → bỏ qua
        out.push({ site: site || linkHost(url) || 'Liên kết', url, color: '', icon: '', kind });
      });
      return out;
    };
    return read('#afExtLinksList', 'ext').concat(read('#afOtherLinksList', 'other'));
  }

  // Gộp theo loại: ext lấy bản fresh (ghi đè), other giữ bản cũ + thêm fresh chưa có (dedupe url)
  function mergeLinksByKind(existing, fresh) {
    const cur = Array.isArray(existing) ? existing : [];
    const fr = Array.isArray(fresh) ? fresh : [];
    const extFresh = fr.filter((l) => linkKindOf(l) === 'ext');
    const otherOld = cur.filter((l) => linkKindOf(l) === 'other');
    const otherFresh = fr.filter((l) => linkKindOf(l) === 'other')
      .filter((l) => !otherOld.some((o) => o.url === l.url) && !extFresh.some((e) => e.url === l.url));
    return extFresh.concat(otherOld, otherFresh);
  }

  function updatePosterPreview() {
    const url = $('#af_poster').value.trim();
    const prev = $('#af_posterPreview');
    if (!prev) return;
    prev.innerHTML = url ? '<img src="' + esc(url) + '" alt="Xem trước poster" onerror="this.remove()" />' : '';
  }

  function animFormPayload() {
    const splitList = (id) => $('#' + id).value.split(',').map((s) => s.trim()).filter(Boolean);
    return {
      title: $('#af_title').value.trim(),
      synopsis: $('#af_synopsis').value.trim(),
      poster_url: $('#af_poster').value.trim(),
      status: $('#af_status').value,
      rating: parseFloat($('#af_rating').value) || 0,
      genres: splitList('af_genres'),
      // Tags: chuyển danh sách tên thành [{"name","rank","spoiler"}] — rank mặc định 0 nếu nhập thủ công
      tags: splitList('af_tags').map((n) => ({ name: n, rank: 0, spoiler: false })),
      studio: $('#af_studio').value.trim(),
      year: $('#af_year').value ? parseInt($('#af_year').value, 10) : null,
      total_episodes: parseInt($('#af_total_ep').value, 10) || 0,
      watched_episodes: parseInt($('#af_watched_ep').value, 10) || 0,
      // Trạng thái xem + điểm ♥ của riêng chủ web (mục 🌸 và ♥ ngoài danh sách)
      my_status: $('#af_my_status').value || 'Chưa xem',
      my_rating: Math.max(0, Math.min(10, parseInt($('#af_my_rating').value, 10) || 0)),
      seiyuu: collectSeiyuuFromEditors(),
      // Thông tin bổ sung từ AniList
      title_romaji: $('#af_title_romaji').value.trim(),
      title_native: $('#af_title_native').value.trim(),
      title_synonyms: cleanAltTitles(splitList('af_title_synonyms')),
      start_date: $('#af_start_date').value.trim(),
      end_date: $('#af_end_date').value.trim(),
      season: $('#af_season').value.trim(),
      source: $('#af_source').value.trim(),
      hashtag: $('#af_hashtag').value.trim(),
      producers: splitList('af_producers'),
      // Liên kết ngoài: đọc từ editor trong form (2 nhóm ext/other) — dòng không có URL bị bỏ qua
      links: collectLinksFromEditors()
    };
  }

  async function saveAnime(e) {
    e.preventDefault();
    if (!State.isLoggedIn) { toast('Đăng nhập để thêm anime.', 'error'); return; }
    // Admin: CRUD kho chung. Member: chỉ THÊM MỚI (thêm thẳng, khỏi duyệt);
    // sửa/xóa kho chung vẫn chỉ admin (RLS + check dưới đây).
    const title = $('#af_title').value.trim();
    if (!title) { toast('Vui lòng nhập tên anime.', 'warning'); return; }
    const payload = animFormPayload();
    const id = $('#af_id').value;
    // Chặn 18+ phía client (lớp đẹp — trigger SQL là lớp cuối, F12 cũng chặn).
    // Auto-fill AniList đã query isAdult:false nên sạch sẵn; đây chặn nốt
    // đường thêm tay + Jikan fallback.
    if (isAdultAnime(payload)) {
      toast('⛔ Nội dung 18+ bị chặn trên web này.', 'error', 5000);
      return;
    }
    // Chặn trùng tên chính: y hệt thì chặn (sửa record cũ thì bỏ qua chính nó).
    // Season/phần mới (tên khác) vẫn thêm được bình thường.
    const dup = findAnimeByName(
      [payload.title],
      id || null
    );
    if (dup) {
      toast('⛔ Anime đã tồn tại: "' + (dup.title || '') + '" — không thêm trùng.', 'error', 5000);
      return;
    }
    const btn = $('#saveAnimeBtn');
    btn.disabled = true;
    let error;
    let newAnimeId = null;
    if (id) {
      // Sửa kho chung: CHỈ ADMIN (member bị RLS chặn ngay cả khi bypass check này).
      if (!State.isAdmin) {
        btn.disabled = false;
        toast('Chỉ admin mới sửa được kho chung. Bạn vẫn chấm điểm/trạng thái RIÊNG của mình ngoài card.', 'warning', 5000);
        return;
      }
      // Sửa anime có sẵn: nếu trạng thái xem ĐỔI thì áp đúng logic như bấm nút ngoài card
      // (chọn "Đã xem" → +1 lần xem + ghi ngày hôm nay; bỏ "Đã xem" → trừ đi 1 lần).
      const old = State.animes.find((x) => String(x.id) === String(id));
      if (old) {
        Object.assign(payload, watchDatesPatchForStatusChange(old.my_status, old.watch_dates, payload.my_status));
      }
      const r = await State.supabase.from('animes').update(payload).eq('id', id);
      error = r.error;
    } else {
      // Thêm anime mới: chọn sẵn "Đã xem" cũng tính 1 lần xem + ngày hôm nay.
      // ADMIN thêm → duyệt luôn (lên trang chủ).
      // MEMBER thêm → CHỜ DUYỆT (is_approved=false do trigger set_anime_approval ép —
      // client không tự duyệt được, F12 cũng vậy), chỉ hiện ở panel Quản trị.
      Object.assign(payload, watchDatesPatchForStatusChange('', [], payload.my_status));
      payload.is_adult = false; // cờ sạch client — trigger SQL kiểm tra lại
      const r = await State.supabase.from('animes').insert(payload).select('id').maybeSingle();
      error = r.error;
      if (!error && r.data) newAnimeId = r.data.id;
      // Link vào My List của người thêm (điểm/trạng thái họ vừa chọn trong form).
      if (!error && newAnimeId && State.myUid && !State.isAdmin) {
        await State.supabase.from('user_anime_states').upsert({
          user_id: State.myUid, anime_id: newAnimeId,
          my_rating: payload.my_rating || 0, my_status: payload.my_status || 'Chưa xem',
          watched_episodes: payload.watched_episodes || 0,
          watch_count: payload.watch_count || 0, watch_dates: payload.watch_dates || []
        }, { onConflict: 'user_id,anime_id' });
      }
    }
    btn.disabled = false;
    if (error) {
      const msg = String(error.message || '');
      if (/18\+/i.test(msg)) toast('⛔ Nội dung 18+ bị chặn trên web này.', 'error', 5000);
      else toast('Lưu thất bại: ' + error.message, 'error', 5000);
      return;
    }
    if (newAnimeId && State.myUid) await loadMyListData();
    if (newAnimeId && !State.isAdmin) {
      toast('Đã gửi anime — đang CHỜ ADMIN DUYỆT ✅ (hiện ở Quản trị, chưa lên trang chủ).', 'success', 5000);
    } else {
      toast('Đã lưu anime ✅', 'success');
    }
    closeModal('animeFormModal');
    await loadAnimes();
    renderAdminAnimeList();
    // Sửa từ trang chi tiết → loadAnimes() thay mới State.animes nhưng State.currentAnime
    // vẫn trỏ tới object CŨ, nên modal chi tiết sẽ hiện dữ liệu cũ. Trỏ lại record mới
    // và vẽ lại modal để thấy ngay thay đổi (vd vừa sửa "Trạng thái 🌸" / "Tự đánh giá").
    if (id && State.currentAnime && String(State.currentAnime.id) === String(id)) {
      const fresh = State.animes.find((x) => String(x.id) === String(id));
      const amEl = $('#animeModal');
      if (fresh && amEl && amEl.classList.contains('open')) {
        State.currentAnime = fresh;
        renderAnimeDetail(fresh);
      }
    }
  }

  // Duyệt anime member thêm (chờ duyệt → lên trang chủ). Chỉ admin.
  async function approveAnime(id) {
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return; }
    const { error } = await State.supabase.from('animes').update({ is_approved: true }).eq('id', id);
    if (error) { toast('Duyệt thất bại: ' + error.message, 'error', 5000); return; }
    const a = State.animes.find((x) => String(x.id) === String(id));
    if (a) a.is_approved = true;
    toast('Đã duyệt — anime lên trang chủ ✅', 'success');
    renderAdminAnimeList();
    renderAnimeGrid(true);
  }

  async function deleteAnime(id) {
    if (!State.isAdmin) return;
    const { error } = await State.supabase.from('animes').delete().eq('id', id);
    if (error) { toast('Xóa thất bại: ' + error.message, 'error'); return; }
    State.adminSelectedAnime.delete(String(id));
    toast('Đã xóa anime.', 'success');
    await loadAnimes();
    renderAdminAnimeList();
  }

  // Xóa hàng loạt anime đã tick chọn — hộp xác nhận (xoá vĩnh viễn, không thể hoàn tác)
  async function bulkDeleteAnime() {
    if (!State.isAdmin) return;
    const ids = Array.from(State.adminSelectedAnime);
    if (ids.length === 0) { toast('Chưa chọn anime nào.', 'warning'); return; }
    if (!confirm('Bạn sắp XÓA VĨNH VIỄN ' + ids.length + ' anime — không thể hoàn tác!\n\nXác nhận xóa?')) return;
    const { error } = await State.supabase.from('animes').delete().in('id', ids);
    if (error) { toast('Xóa thất bại: ' + error.message, 'error'); return; }
    ids.forEach((id) => State.adminSelectedAnime.delete(String(id)));
    toast('Đã xóa ' + ids.length + ' anime.', 'success');
    await loadAnimes();
    renderAdminAnimeList();
  }

  // Xóa hàng loạt bình luận đã tick chọn — hộp xác nhận (xoá vĩnh viễn, không thể hoàn tác)
  async function bulkDeleteComments() {
    if (!State.isAdmin) return;
    const ids = Array.from(State.adminSelectedComments);
    if (ids.length === 0) { toast('Chưa chọn bình luận nào.', 'warning'); return; }
    if (!confirm('Bạn sắp XÓA VĨNH VIỄN ' + ids.length + ' bình luận — không thể hoàn tác!\n\nXác nhận xóa?')) return;
    const { error } = await State.supabase.from('comments').delete().in('id', ids);
    if (error) { toast('Xóa thất bại: ' + error.message, 'error'); return; }
    ids.forEach((id) => State.adminSelectedComments.delete(String(id)));
    toast('Đã xóa ' + ids.length + ' bình luận.', 'success');
    State._adminCommentsCache = null;
    await renderAdminCommentList();
    if (State.currentAnime) loadComments(State.currentAnime.id);
  }

  /* ──────────────────────────────────────────────────────
     15. ADMIN PANEL — CRUD SONGS
     ────────────────────────────────────────────────────── */
  function renderAdminSongList() {
    const list = $('#adminSongList');
    if (!State.isAdmin) { list.innerHTML = ''; return; }
    if (State.songs.length === 0) {
      list.innerHTML = '<p class="empty-desc">Chưa có bài hát nào.</p>';
      return;
    }
    list.innerHTML = State.songs.map((s) =>
      '<div class="admin-row" data-id="' + esc(s.id) + '">' +
        '<div class="admin-row-thumb">' + (s.cover_url ? '<img src="' + esc(s.cover_url) + '" alt="" onerror="this.remove()" />' : '🎜') + '</div>' +
        '<div class="admin-row-info">' +
          '<div class="admin-row-title">' + esc(s.title || 'Không tên') + '</div>' +
          '<div class="admin-row-sub">' + esc([s.artist, s.anime, s.song_type].filter(Boolean).join(' · ') || '—') + '</div>' +
        '</div>' +
        '<div class="admin-row-actions">' +
          '<button class="mini-btn primary" data-spact="edit" data-id="' + esc(s.id) + '">✏️</button>' +
          '<button class="mini-btn danger" data-spact="del" data-id="' + esc(s.id) + '">🗑</button>' +
        '</div>' +
      '</div>'
    ).join('');
  }

  function openSongForm(song) {
    $('#songFormTitle').textContent = song ? '✏️ Sửa bài hát' : '＋ Thêm bài hát';
    $('#sf_id').value = song ? song.id : '';
    $('#sf_title').value = song ? song.title || '' : '';
    $('#sf_artist').value = song ? song.artist || '' : '';
    $('#sf_youtube').value = song ? song.youtube_id || '' : '';
    $('#sf_anime').value = song ? song.anime || '' : '';
    $('#sf_type').value = song ? song.song_type || 'OST' : 'OST';
    $('#sf_cover').value = song ? song.cover_url || '' : '';
    openModal('songFormModal');
  }

  async function saveSong(e) {
    e.preventDefault();
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return; }
    const title = $('#sf_title').value.trim();
    const yid = parseYoutubeId($('#sf_youtube').value);
    if (!title) { toast('Vui lòng nhập tên bài hát.', 'warning'); return; }
    if (!yid) { toast('YouTube ID không hợp lệ.', 'warning'); return; }
    const payload = {
      title,
      artist: $('#sf_artist').value.trim(),
      youtube_id: yid,
      anime: $('#sf_anime').value.trim(),
      song_type: $('#sf_type').value,
      cover_url: $('#sf_cover').value.trim()
    };
    const id = $('#sf_id').value;
    const btn = $('#saveSongBtn');
    btn.disabled = true;
    let error;
    if (id) {
      const r = await State.supabase.from('songs').update(payload).eq('id', id);
      error = r.error;
    } else {
      const r = await State.supabase.from('songs').insert(payload);
      error = r.error;
    }
    btn.disabled = false;
    if (error) { toast('Lưu thất bại: ' + error.message, 'error', 5000); return; }
    toast('Đã lưu bài hát ✅', 'success');
    closeModal('songFormModal');
    await loadSongs();
    renderAdminSongList();
  }

  async function deleteSong(id) {
    if (!State.isAdmin) return;
    if (!confirm('Xóa bài hát này?')) return;
    const { error } = await State.supabase.from('songs').delete().eq('id', id);
    if (error) { toast('Xóa thất bại: ' + error.message, 'error'); return; }
    toast('Đã xóa bài hát.', 'success');
    await loadSongs();
    renderAdminSongList();
  }

  /* ──────────────────────────────────────────────────────
     16. ADMIN PANEL — QUẢN LÝ BÌNH LUẬN
     ────────────────────────────────────────────────────── */
  async function renderAdminCommentList() {
    const list = $('#adminCommentList');
    if (!State.isAdmin) { list.innerHTML = ''; return; }
    // Lần đầu hoặc gọi lại sau CRUD → nạp lại data
    if (!State._adminCommentsCache) {
      const { data, error } = await State.supabase
        .from('comments')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) { list.innerHTML = '<p class="empty-desc">Lỗi tải bình luận.</p>'; return; }
      State._adminCommentsCache = data || [];
    }
    let items = State._adminCommentsCache;
    if (items.length === 0) {
      list.innerHTML = '<p class="empty-desc">Không có bình luận nào.</p>';
      return;
    }
    // Lọc theo từ khoá
    const q = ($('#adminCommentSearch') ? $('#adminCommentSearch').value : '').trim().toLowerCase();
    if (q) {
      items = items.filter((c) => {
        const animeName = c.anime_id == null ? '' : ((State.animes.find((a) => a.id === c.anime_id) || {}).title || '');
        return (c.author_name || '').toLowerCase().includes(q)
          || (c.content || '').toLowerCase().includes(q)
          || animeName.toLowerCase().includes(q);
      });
    }
    // Sắp xếp
    const sortVal = $('#adminCommentSort') ? $('#adminCommentSort').value : 'newest';
    items = items.slice().sort((a, b) => {
      if (sortVal === 'oldest') return new Date(a.created_at || 0) - new Date(b.created_at || 0);
      if (sortVal === 'title') return String(a.author_name || '').localeCompare(String(b.author_name || ''), 'vi');
      return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });
    if (items.length === 0) {
      list.innerHTML = '<p class="empty-desc">Không có bình luận khớp.</p>';
      return;
    }
    list.innerHTML = items.map((c) => {
      const animeName = c.anime_id == null
        ? '💬 Chat All'
        : ((State.animes.find((a) => a.id === c.anime_id) || {}).title || '—');
      const checked = State.adminSelectedComments.has(String(c.id));
      return (
        '<div class="admin-row' + (checked ? ' selected' : '') + '" data-id="' + esc(c.id) + '">' +
          '<input type="checkbox" class="admin-cb" data-cbid="' + esc(c.id) + '"' + (checked ? ' checked' : '') + ' />' +
          '<div class="admin-row-info">' +
            '<div class="admin-row-title">' + esc((c.author_name || 'Ẩn danh') + (c.is_pinned ? ' 📌' : '')) + '</div>' +
            '<div class="admin-row-sub">' + esc((animeName || '—') + ' · ' + timeAgo(c.created_at)) + '</div>' +
          '</div>' +
          '<div class="admin-row-actions">' +
            '<button class="mini-btn primary" data-cact="pin" data-id="' + esc(c.id) + '">' + (c.is_pinned ? 'Bỏ ghim' : 'Ghim') + '</button>' +
            '<button class="mini-btn danger" data-cact="del" data-id="' + esc(c.id) + '">🗑</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');
    syncAdminBulkBar('comments');
  }

  async function adminCommentAction(act, id) {
    if (!State.isAdmin) return;
    if (act === 'del') {
      const { error } = await State.supabase.from('comments').delete().eq('id', id);
      if (error) { toast('Lỗi: ' + error.message, 'error'); return; }
      State.adminSelectedComments.delete(String(id));
      toast('Đã xóa.', 'success');
    } else if (act === 'pin') {
      const row = document.querySelector('#adminCommentList .admin-row[data-id="' + id + '"]');
      const isPinned = row ? (row.querySelector('.admin-row-title').textContent.includes('📌')) : false;
      const { error } = await State.supabase.from('comments').update({ is_pinned: !isPinned }).eq('id', id);
      if (error) { toast('Lỗi: ' + error.message, 'error'); return; }
      toast(isPinned ? 'Đã bỏ ghim.' : 'Đã ghim 📌', 'success');
    }
    State._adminCommentsCache = null; // xoá cache để nạp lại sau CRUD
    await renderAdminCommentList();
    if (State.currentAnime) loadComments(State.currentAnime.id);
  }

  // Đồng bộ thanh bulk-select: đếm số mục đã chọn + trạng thái nút xóa / select-all.
  // NGUỒN SỰ THẬT DUY NHẤT là State.adminSelectedAnime/Comments — hàm này CHỈ ĐỌC,
  // không bao giờ clear Set (bản cũ clear ở đây nên tick chọn nào cũng mất ngay).
  function syncAdminBulkBar(kind) {
    const isAnime = kind === 'anime';
    const set = isAnime ? State.adminSelectedAnime : State.adminSelectedComments;
    const listSel = isAnime ? '#adminAnimeList' : '#adminCommentList';
    const countEl = $(isAnime ? 'animeSelectedCount' : 'commentSelectedCount');
    const selAll = $(isAnime ? 'animeSelectAll' : 'commentSelectAll');
    const delBtn = $(isAnime ? 'animeBulkDelBtn' : 'commentBulkDelBtn');
    const clearBtn = $(isAnime ? 'animeClearSelBtn' : 'commentClearSelBtn');
    // Quét DOM: checkbox nào tick mà Set chưa có → thêm; highlight theo checkbox.
    // KHÔNG xoá id khỏi Set khi DOM không còn dòng đó (lọc/tìm kiếm ẩn dòng đi nhưng
    // lựa chọn vẫn giữ — render lại sau sẽ tick lại đúng).
    const cbs = Array.from(document.querySelectorAll(listSel + ' .admin-cb'));
    cbs.forEach((cb) => {
      const id = String(cb.dataset.cbid);
      if (cb.checked) set.add(id);
      else set.delete(id);
      const row = cb.closest('.admin-row');
      if (row) row.classList.toggle('selected', cb.checked);
    });
    const n = set.size;
    const total = cbs.length;
    const checkedAll = total > 0 && n === total;
    // Hiển thị count + nút
    if (countEl) countEl.textContent = (total ? 'Tổng ' + total + ' · ' : '') + 'Chọn ' + n + ' mục';
    if (delBtn) delBtn.disabled = n === 0;
    if (clearBtn) clearBtn.disabled = n === 0;
    // Select-all chỉ true khi chọn hết; indeterminate khi chọn một phần
    if (selAll) {
      selAll.disabled = total === 0;
      selAll.checked = checkedAll;
      selAll.indeterminate = !checkedAll && n > 0 && n < total;
    }
    // Nút backfill (ảnh NV / dữ liệu AniList / liên kết) chỉ bật khi có anime được chọn
    if (isAnime) {
      const has = n > 0;
      ['backfillCharsBtn', 'backfillDataBtn', 'backfillLinksBtn'].forEach((bid) => {
        const b = document.getElementById(bid);
        if (b) b.disabled = !has;
      });
    }
  }

  // Huỷ toàn bộ tick chọn (anime / bình luận): xóa hết Set + bỏ tick + bỏ highlight dòng
  function clearAdminSelection(kind) {
    const isAnime = kind === 'anime';
    const set = isAnime ? State.adminSelectedAnime : State.adminSelectedComments;
    set.clear();
    document.querySelectorAll((isAnime ? '#adminAnimeList' : '#adminCommentList') + ' .admin-cb')
      .forEach((cb) => { cb.checked = false; });
    document.querySelectorAll((isAnime ? '#adminAnimeList' : '#adminCommentList') + ' .admin-row')
      .forEach((r) => r.classList.remove('selected'));
    syncAdminBulkBar(kind);
  }

  // Tick chọn 1 dòng + đồng bộ highlight (dùng chung cho click / shift-click)
  function setAdminRowChecked(kind, cb, checked) {
    const isAnime = kind === 'anime';
    const set = isAnime ? State.adminSelectedAnime : State.adminSelectedComments;
    const id = String(cb.dataset.cbid);
    cb.checked = checked;
    if (checked) set.add(id);
    else set.delete(id);
    const row = cb.closest('.admin-row');
    if (row) row.classList.toggle('selected', checked);
  }

  // Shift-click chọn theo DẢI (desktop): click thường đặt mốc (anchor),
  // shift+click dòng khác → tick/bỏ tick toàn bộ dòng giữa anchor và dòng hiện tại.
  // Anchor LƯU THEO VỊ TRÍ INDEX (không lưu id) nên lọc/tìm kiếm render lại vẫn đúng dải.
  const _shiftAnchorIdx = { anime: -1, comments: -1 };
  function handleAdminShiftRange(kind, cb, listSel) {
    const cbs = Array.from(document.querySelectorAll(listSel + ' .admin-cb'));
    const idx = cbs.indexOf(cb);
    if (idx === -1) return;
    const anchorIdx = _shiftAnchorIdx[kind];
    if (anchorIdx < 0 || anchorIdx >= cbs.length) {
      _shiftAnchorIdx[kind] = idx;
      setAdminRowChecked(kind, cb, cb.checked);
      syncAdminBulkBar(kind);
      return;
    }
    const checked = cb.checked;
    const from = Math.min(anchorIdx, idx);
    const to = Math.max(anchorIdx, idx);
    for (let i = from; i <= to; i++) setAdminRowChecked(kind, cbs[i], checked);
    _shiftAnchorIdx[kind] = idx; // dải tiếp theo nối từ đây (kiểu Gmail/Explorer)
    syncAdminBulkBar(kind);
  }

  /* ──────────────────────────────────────────────────────
     17. ANILIST API — AUTO-FILL FORM
     (Thay thế Jikan/MAL — AniList GraphQL miễn phí, không cần
     key, ổn định hơn nhiều so với Jikan hay bị quá tải 504)
     ────────────────────────────────────────────────────── */
// ── Fallback Jikan (MyAnimeList) khi AniList đang ngừng ───────────────────────
  // Map nguồn Jikan (chuỗi tự do) → enum AniList để tái sử dụng nhãn tiếng Việt
  function mapJikanSourceToEnum(s) {
    const m = {
      'Manga': 'MANGA', 'Light novel': 'LIGHT_NOVEL', 'Light Novel': 'LIGHT_NOVEL',
      'Original': 'ORIGINAL', 'Novel': 'NOVEL', 'Visual novel': 'VISUAL_NOVEL', 'Visual Novel': 'VISUAL_NOVEL',
      'Video game': 'VIDEO_GAME', 'Video Game': 'VIDEO_GAME', 'Game': 'GAME',
      'Web manga': 'WEB_MANGA', 'Web Manga': 'WEB_MANGA', 'Web novel': 'WEB_NOVEL', 'Web Novel': 'WEB_NOVEL',
      'Music': 'MUSIC', 'Comic': 'COMIC', 'Other': 'OTHER', 'Book': 'OTHER'
    };
    return m[s] || '';
  }

  // Map 1 kết quả Jikan v4 → shape giống AniList (dùng chung applyAnilistToForm / backfill)
  function mapJikanToAnilistShape(j) {
    if (!j) return null;
    const parts = (p) => (p && p.year ? { year: p.year, month: p.month || 1, day: p.day || 1 } : null);
    const iso = (s) => { if (!s) return null; const t = new Date(s); return isNaN(t.getTime()) ? null : { year: t.getFullYear(), month: t.getMonth() + 1, day: t.getDate() }; };
    const dFrom = (j.aired && j.aired.prop && j.aired.prop.from) || iso((j.aired || {}).from);
    const dTo = (j.aired && j.aired.prop && j.aired.prop.to) || iso((j.aired || {}).to);
    const seasonEnum = { 'winter': 'WINTER', 'spring': 'SPRING', 'summer': 'SUMMER', 'fall': 'FALL' }[String(j.season || '').toLowerCase()] || '';
    const studios = (j.studios || []).map((s) => ({ id: s.mal_id, name: s.name, isAnimationStudio: true }));
    const producers = (j.producers || []).map((p) => ({ id: p.mal_id, name: p.name, isAnimationStudio: false }));
    return {
      _src: 'jikan', // đánh dấu nguồn Jikan — id là MAL id, KHÔNG dùng cho AniList Media(id:)
      id: j.mal_id,
      title: { romaji: j.title || '', english: j.title_english || j.title || '', native: j.title_japanese || '', synonyms: (j.title_synonyms || []).filter(Boolean) },
      coverImage: { extraLarge: (j.images && j.images.jpg && j.images.jpg.large_image_url) || '', large: (j.images && j.images.jpg && j.images.jpg.image_url) || '' },
      description: j.synopsis || '',
      status: ({ 'Currently Airing': 'RELEASING', 'Finished Airing': 'FINISHED', 'Not yet aired': 'NOT_YET_RELEASED' })[j.status] || 'FINISHED',
      averageScore: j.score != null ? Math.round(j.score * 10) : 0,
      seasonYear: (dFrom && dFrom.year) || j.year || 0,
      season: seasonEnum,
      source: mapJikanSourceToEnum(j.source),
      hashtag: '',
      startDate: dFrom,
      endDate: dTo,
      studios: { nodes: studios.concat(producers) },
      episodes: j.episodes != null ? j.episodes : 0,
      genres: (j.genres || []).map((g) => g.name)
    };
  }

  // Tìm anime trên Jikan v4 (tối đa 6), trả mảng shape-AniList
  async function fetchJikanForSearch(q) {
    const url = 'https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(q) + '&limit=6&sfw=true';
    // Jikan hay 504 "failed to connect to MyAnimeList" — thử lại tối đa 2 lần, nghỉ ngắn
    let lastErr = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'Accept': 'application/json' }, signal: State.jikanAbort.signal });
        if (res.ok) {
          const body = await res.json();
          const items = ((body && body.data) || []).map(mapJikanToAnilistShape).filter(Boolean);
          if (items.length) return items;
        } else {
          lastErr = new Error('HTTP ' + res.status);
        }
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        lastErr = e;
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 900));
    }
    throw lastErr || new Error('Jikan không trả kết quả');
  }

  // Map 1 kết quả Kitsu → shape giống AniList (dùng chung cho form + backfill)
  function mapKitsuToAnilistShape(k, genresMap) {
    if (!k || !k.attributes) return null;
    const a = k.attributes || {};
    const titles = a.titles || {};
    const iso = (s) => { if (!s) return null; const t = new Date(s); return isNaN(t.getTime()) ? null : { year: t.getFullYear(), month: t.getMonth() + 1, day: t.getDate() }; };
    const start = iso(a.startDate);
    const seasonFromDate = (d) => { if (!d) return ''; const mo = d.month || 1; return mo <= 3 ? 'WINTER' : mo <= 6 ? 'SPRING' : mo <= 9 ? 'SUMMER' : 'FALL'; };
    const seasonEnum = { 'winter': 'WINTER', 'spring': 'SPRING', 'summer': 'SUMMER', 'fall': 'FALL' }[String(a.season || '').toLowerCase()] || seasonFromDate(start);
    const gids = (k.relationships && k.relationships.genres && k.relationships.genres.data || []).map((r) => r.id);
    const genres = gids.map((gid) => (genresMap && genresMap.get(String(gid))) || '').filter(Boolean);
    const rating = parseFloat(a.averageRating);
    return {
      _src: 'kitsu', // id là kitsu id — KHÔNG dùng cho AniList Media(id:)
      id: k.id,
      title: {
        romaji: a.canonicalTitle || titles.en_jp || titles.en || '',
        english: titles.en || a.canonicalTitle || '',
        native: titles.ja_jp || a.canonicalTitle || '',
        synonyms: (a.abbreviatedTitles || []).filter(Boolean)
      },
      coverImage: { extraLarge: (a.posterImage && a.posterImage.large) || '', large: (a.posterImage && a.posterImage.medium) || '' },
      description: stripHtml(String(a.synopsis || '').replace(/<br\s*\/?>/gi, '\n')),
      status: ({ 'current': 'RELEASING', 'finished': 'FINISHED', 'upcoming': 'NOT_YET_RELEASED', 'unreleased': 'NOT_YET_RELEASED' })[String(a.status || '').toLowerCase()] || 'FINISHED',
      averageScore: !isNaN(rating) ? Math.round(rating) : 0,
      seasonYear: (start && start.year) || 0,
      season: seasonEnum,
      source: '',
      hashtag: '',
      startDate: start,
      endDate: iso(a.endDate),
      studios: { nodes: [] },
      episodes: a.episodeCount != null ? a.episodeCount : 0,
      genres
    };
  }

  // Tìm anime trên Kitsu (tối đa 6), trả mảng shape-AniList — dự phòng khi cả AniList lẫn Jikan ngừng
  async function fetchKitsuForSearch(q) {
    const url = 'https://kitsu.app/api/edge/anime?filter[text]=' + encodeURIComponent(q) + '&page[limit]=6&page[offset]=0&include=genres';
    const res = await fetch(url, { headers: { 'Accept': 'application/vnd.api+json' }, signal: State.jikanAbort.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    const genresMap = new Map();
    for (const inc of (body && body.included) || []) {
      if (inc.type === 'genres') genresMap.set(String(inc.id), (inc.attributes && inc.attributes.name) || '');
    }
    return ((body && body.data) || []).map((k) => mapKitsuToAnilistShape(k, genresMap)).filter(Boolean);
  }

  // Render danh sách kết quả dùng chung (AniList hoặc Jikan fallback).
  // Lọc 18+ ngay ở kết quả tìm kiếm (Jikan/Kitsu có thể trả hentai dù đã sfw=true).
  function renderAnilistItems(items) {
    const clean = (Array.isArray(items) ? items : []).filter((it) => {
      if (!it) return false;
      if (it.isAdult === true) return false;
      const hay = [
        it.title && (it.title.romaji || it.title.english), it.synopsis,
        (it.genres || []).join(' '),
        ((it.tags || []).map((t) => (t && t.name) || t).join(' '))
      ].join(' ');
      return !ADULT_RE.test(String(hay || ''));
    });
    return clean.map((it) => {
      const thumb = (it.coverImage && (it.coverImage.extraLarge || it.coverImage.large)) || '';
      const subParts = [];
      subParts.push(it.episodes != null ? it.episodes + ' tập' : 'Chưa rõ số tập');
      if (it.seasonYear) subParts.push(String(it.seasonYear));
      if (it.averageScore != null && it.averageScore > 0) subParts.push(Math.round(it.averageScore / 10) + '/10 điểm');
      const tagLbl = { jikan: 'Jikan', kitsu: 'Kitsu' }[it._src];
      const tag = tagLbl ? '<span class="jikan-src-tag">' + tagLbl + '</span>' : '';
      return (
        '<div class="jikan-result-item" data-json="' + esc(JSON.stringify(it)).replace(/"/g, '&quot;') + '">' +
          '<div class="jikan-result-thumb">' + (thumb ? '<img src="' + esc(thumb) + '" alt="" loading="lazy" onerror="this.remove()" />' : '') + '</div>' +
          '<div class="jikan-result-info">' +
            '<div class="jikan-result-title">' + tag + esc((it.title && (it.title.romaji || it.title.english)) || '') + '</div>' +
            '<div class="jikan-result-sub">' + esc(subParts.join(' · ')) + '</div>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }
  async function anilistSearch(query) {
    if (State.jikanAbort) State.jikanAbort.abort();
    State.jikanAbort = new AbortController();
    const results = $('#jikanResults');
    results.innerHTML = '<p class="empty-desc">Đang tra cứu trên AniList...</p>';
    show('jikanResults');
    try {
      const gql = 'query ($search: String) { Page(page: 1, perPage: 6) { media(search: $search, type: ANIME, sort: SEARCH_MATCH, isAdult: false) { id title { romaji english native } synonyms coverImage { extraLarge large } description status averageScore seasonYear season source hashtag startDate { year month day } endDate { year month day } studios(isMain: true) { nodes { id name isAnimationStudio } } episodes genres tags { name rank isMediaSpoiler isGeneralSpoiler } externalLinks { site url color icon type } } } }';
      let data = null;
      let lastErr = null;
      // Thử lại tối đa 3 lần nếu gặp lỗi tạm thời (429/503/504)
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await fetch(State.config.ANILIST_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ query: gql, variables: { search: query } }),
            signal: State.jikanAbort.signal
          });
          if (res.ok) { data = await res.json(); break; }
          lastErr = new Error('HTTP ' + res.status);
          if (res.status !== 429 && res.status !== 503 && res.status !== 504) break;
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          lastErr = e;
        }
        if (attempt < 3) await new Promise((r) => setTimeout(r, 700 * attempt));
      }

      // AniList thất bại (vd. 403 — API đang tạm ngừng "temporarily disabled") → tự fallback Jikan rồi Kitsu/MAL
      if (!data) {
        let fallbackItems = null;
        let srcUsed = '';
        try {
          fallbackItems = await fetchJikanForSearch(query);
          srcUsed = 'Jikan';
        } catch (e) {
          if (e.name === 'AbortError') throw e; /* Jikan cũng lỗi — thử tiếp Kitsu */
        }
        if (!fallbackItems || !fallbackItems.length) {
          try {
            fallbackItems = await fetchKitsuForSearch(query);
            srcUsed = 'Kitsu';
          } catch (e) {
            if (e.name === 'AbortError') throw e;
          }
        }
        if (fallbackItems && fallbackItems.length) {
          const st = (lastErr && lastErr.message) ? lastErr.message.replace('HTTP ', '') : 'lỗi';
          const srcNote = srcUsed === 'Jikan' ? 'hiển thị dữ liệu từ Jikan / MyAnimeList' : 'hiển thị dữ liệu từ Kitsu (Jikan/MAL cũng đang lỗi)';
          results.innerHTML =
            '<p class="empty-desc jikan-note">⚠️ AniList đang tạm ngừng (HTTP ' + esc(st) + ') — ' + srcNote + '. Hashtag & Studio chỉ AniList cung cấp nên có thể trống; Seiyuu lấy từ Jikan nếu có.</p>' +
            renderAnilistItems(fallbackItems);
          return;
        }
        throw lastErr || new Error('Không có phản hồi từ AniList.');
      }

      const items = (data && data.data && data.data.Page && data.data.Page.media) || [];
      if (items.length === 0) {
        results.innerHTML = '<p class="empty-desc">Không tìm thấy anime nào. Thử tên khác hoặc điền thủ công bên dưới.</p>';
        return;
      }
      results.innerHTML = renderAnilistItems(items);
    } catch (err) {
      if (err.name !== 'AbortError') {
        results.innerHTML = '<p class="empty-desc">Lỗi tra cứu AniList/Jikan: ' + esc(err.message) + '. Có thể thử lại hoặc điền thủ công bên dưới.</p>';
      }
    }
  }

  // Gọi AniList GraphQL đơn giản (không retry)
  async function anilistGraphQL(query, variables) {
    const res = await fetch(State.config.ANILIST_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ query, variables })
    });
    return res.ok ? await res.json() : null;
  }

  // Fetch dàn diễn viên lồng tiếng + ẢNH NHÂN VẬT theo id AniList
  async function anilistFetchCast(id) {
    const gql = 'query ($id: Int) { Media(id: $id) { characters(sort: ROLE, perPage: 25) { edges { node { name { full } image { large } } voiceActors(language: JAPANESE) { name { full } image { large } } } } } }';
    const data = await anilistGraphQL(gql, { id });
    const edges = (data && data.data && data.data.Media && data.data.Media.characters && data.data.Media.characters.edges) || [];
    const voices = [];
    for (const edge of edges) {
      const va = edge.voiceActors && edge.voiceActors[0];
      if (va) {
        voices.push({
          name: (va.name && va.name.full) || '',
          character: (edge.node && edge.node.name && edge.node.name.full) || '',
          image: (va.image && va.image.large) || '',
          charImage: (edge.node && edge.node.image && edge.node.image.large) || ''
        });
      }
    }
    return voices;
  }

  // Fetch dàn diễn viên lồng tiếng từ Jikan/MAL theo MAL id (fallback khi AniList tạm ngừng)
  async function jikanFetchCast(malId) {
    const url = 'https://api.jikan.moe/v4/anime/' + Number(malId) + '/characters';
    const res = await fetch(url, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    const voices = [];
    for (const row of (body && body.data) || []) {
      const vas = (row && row.voice_actors) || [];
      const va = vas.find((v) => /^japanese$/i.test(String(v.language || ''))) || vas[0];
      if (!va || !va.person) continue;
      const char = (row && row.character) || {};
      const img = (o) => (o && (o.image_url || o.large_image_url)) || '';
      voices.push({
        name: (va.person.name) || '',
        character: (char.name) || '',
        image: (va.person.images && (img(va.person.images.jpg) || img(va.person.images.webp))) || '',
        charImage: (char.images && (img(char.images.jpg) || img(char.images.webp))) || ''
      });
    }
    return voices;
  }

  // Tìm MAL id theo tên rồi lấy cast — dùng cho backfill khi AniList tạm ngừng
  async function jikanFindAndCast(title) {
    const searchUrl = 'https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(title) + '&limit=1&sfw=true';
    const res = await fetch(searchUrl, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    const j = body && body.data && body.data[0];
    if (!j) return [];
    return jikanFetchCast(j.mal_id);
  }

  // Host site web (từ URL) — hiểnthị mic sub nume liên kết
  const linkHost = (u) => {
    try { return new URL(u).host.replace(/^www\./, ''); } catch (_e) { return ''; }
  };
  // Inițiale site (2 litere) cho badge — (Crunchyroll -> CR)
  const linkInitials = (s) => String(s || '?').split(/\s+/).map((w) => (w || '?')[0]).join('').slice(0, 2).toUpperCase();

  // Danh sách tên để tìm (romaji, title, native, synonyms) — thử lần lượt tới khi có kết quả
  function extLinkQueryCandidates(a) {
    const out = [];
    const push = (x) => {
      x = String(x || '').trim();
      if (x && !out.includes(x)) out.push(x);
    };
    push(a.title_romaji);
    push(a.title);
    push(a.title_native);
    (Array.isArray(a.title_synonyms) ? a.title_synonyms : []).forEach(push);
    return out;
  }

  // Map externalLinks của 1 Media AniList → [{site,url,color,icon,kind}] —
  // kind: 'ext' (liên kết chính) | 'other' (streaming/link khác). Dedupe theo url, thêm trang AniList vào đầu.
  function anilistLinksFromMedia(m) {
    const links = [];
    const seen = new Set();
    for (const l of ((m && m.externalLinks) || [])) {
      if (!l || !l.url || l.disabled) continue;
      if (seen.has(l.url)) continue;
      seen.add(l.url);
      const kind = String(l.type || '').toUpperCase() === 'STREAMING' ? 'other' : 'ext';
      links.push({ site: (l.site || linkHost(l.url) || 'Liên kết').trim(), url: l.url, color: l.color || '', icon: l.icon || '', kind });
    }
    if (m && m.siteUrl && !links.some((l) => l.url === m.siteUrl)) {
      links.unshift({ site: 'AniList', url: m.siteUrl, color: '#5365f5', icon: '', kind: 'ext' });
    }
    return links;
  }

  // Liên kết từ AniList (official site, trang chủ...) — GraphQL externalLinks + siteUrl
  async function anilistFetchExternalLinks(id) {
    const gql = 'query ($id: Int) { Media(id: $id) { siteUrl externalLinks { site url color icon type } } }';
    const data = await anilistGraphQL(gql, { id });
    const m = data && data.data && data.data.Media;
    if (!m) return null;
    return { links: anilistLinksFromMedia(m) };
  }

  // Fallback Jikan/MAL: /external (kind ext) + /streaming (kind other) tìm theo tên anime
  async function jikanFetchExternalLinks(title) {
    const searchUrl = 'https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(title) + '&limit=1&sfw=true';
    const res = await fetch(searchUrl, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    const j = body && body.data && body.data[0];
    if (!j || !j.mal_id) throw new Error('empty');
    const malUrl = j.url || 'https://myanimelist.net/anime/' + Number(j.mal_id);
    const links = [];
    const getList = async (path, kind, fallbackName) => {
      try {
        const r = await fetch('https://api.jikan.moe/v4/anime/' + Number(j.mal_id) + path, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(8000) });
        if (!r.ok) return;
        const b = await r.json();
        for (const x of (b && b.data) || []) {
          if (x && x.url) links.push({ site: (x.name || linkHost(x.url) || fallbackName).trim(), url: x.url, color: '', icon: '', kind });
        }
      } catch (_e) { /* 1 nguồn lỗi thì bỏ qua — nguồn còn lại vẫn dùng được */ }
    };
    await getList('/external', 'ext', 'Liên kết');
    await getList('/streaming', 'other', 'Link khác');
    // Trang MyAnimeList luôn thêm vào danh sách
    if (!links.some((l) => l.url === malUrl)) links.push({ site: 'MyAnimeList', url: malUrl, color: '#2e51a2', icon: '', kind: 'ext' });
    return { links };
  }

  // Gộp 2 nguồn — dedupe theo url (AniList + Jikan)
  function mergeExtLinks(a, b) {
    if (!a) return b || { links: [] };
    if (!b) return a;
    for (const x of b.links || []) { if (!a.links.some((l) => l.url === x.url)) a.links.push(x); }
    return a;
  }

  // Render danh sách liên kết vào phần thân — mỗi link mở tab mới
  function renderExtLinksInto(body, data) {
    const links = (data && data.links) || [];
    if (!links.length) {
      body.innerHTML = '<div class="links-empty">Không có liên kết cho anime này. 😕</div>';
      return;
    }
    const linkItem = (l) => {
      const host = linkHost(l.url);
      const badgeHtml = l.icon
        ? '<img class="ext-link-fav" src="' + esc(l.icon) + '" alt="" loading="lazy" onerror="this.remove()" />'
        : '<span class="ext-link-badge"' + (l.color ? ' style="background:' + esc(l.color) + '"' : '') + '>' + esc(linkInitials(l.site)) + '</span>';
      return (
        '<a class="ext-link" href="' + esc(l.url) + '" target="_blank" rel="noopener nofollow noreferrer" title="Mở: ' + esc(l.url) + '">' +
          badgeHtml +
          '<span class="ext-link-txt">' +
            '<span class="ext-link-title">' + esc(l.site) + '</span>' +
            '<span class="ext-link-domain">' + esc(host) + '</span>' +
          '</span>' +
          '<span class="ext-link-open">↗</span>' +
        '</a>'
      );
    };
    body.innerHTML = '<div class="links-grid">' + links.map(linkItem).join('') + '</div>';
  }

  // Điều phối chính: cache phiên → AniList → fallback Jikan → render vào modal
  async function loadExternalLinks(a) {
    const body = $('#detailLinksBody');
    if (!body) return;
    const key = String(a.id);
    const cached = State.linksCache.get(key);
    if (cached) { renderExtLinksInto(body, cached); return; }
    if (State.linksBusy.has(key)) return; // đang tải — tránh request trùng
    State.linksBusy.add(key);
    try {
      // 1) AniList: tìm id theo tên, lấy externalLinks + siteUrl
      let result = null;
      let anilistId = null;
      for (const q of extLinkQueryCandidates(a)) {
        try { anilistId = await anilistFindIdByTitle(q); } catch (_e) { anilistId = null; }
        if (anilistId) break;
      }
      if (anilistId) {
        try { result = await anilistFetchExternalLinks(anilistId); } catch (_e) { result = null; }
      }
      // 2) Fallback Jikan/MAL (AniList lỗi hoặc liên kết rỗng)
      const needJikan = !result || !result.links.length;
      if (needJikan) {
        for (const q of extLinkQueryCandidates(a)) {
          try {
            result = mergeExtLinks(result, await jikanFetchExternalLinks(q));
            break;
          } catch (_e) { /* thử tên kế tiếp */ }
        }
      }
      if (!result) result = { links: [] };
      State.linksCache.set(key, result);
      // Admin đang xem mà record chưa có links → tự lưu ngược vào Supabase (chạy 1 lần rồi thôi);
      // gộp theo loại: ghi đè nhóm ext, giữ nhóm other
      if (State.isAdmin && result.links.length && State.supabase) {
        const merged = mergeLinksByKind(a.links, result.links);
        State.supabase.from('animes').update({ links: merged }).eq('id', a.id)
          .then(({ error }) => {
            if (!error) {
              const idx = State.animes.findIndex((x) => String(x.id) === String(a.id));
              if (idx >= 0) State.animes[idx].links = merged;
            }
          })
          .catch(() => {});
      }
      renderExtLinksInto(body, result);
    } finally {
      State.linksBusy.delete(key);
    }
  }

  // Tìm id AniList theo tên anime (dùng cho backfill ảnh nhân vật)
  async function anilistFindIdByTitle(title) {
    const gql = 'query ($search: String) { Page(page: 1, perPage: 1) { media(search: $search, type: ANIME, isAdult: false) { id title { romaji english } } } }';
    const data = await anilistGraphQL(gql, { search: title });
    const m = data && data.data && data.data.Page && data.data.Page.media;
    return (m && m[0] && m[0].id) || null;
  }

  // Nút "Lấy ảnh nhân vật": bổ sung ảnh nhân vật (character art) cho anime đã chọn
  async function backfillCharacterImages() {
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return; }
    const btn = $('#backfillCharsBtn');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    const ids = Array.from(State.adminSelectedAnime);
    if (!ids.length) { toast('Hãy chọn ít nhất 1 anime trước.', 'warning', 4000); btn.disabled = false; return; }
    const list = ids.map((id) => State.animes.find((a) => String(a.id) === String(id))).filter(Boolean);
    if (!list.length) { toast('Anime đã chọn không còn trong danh sách.', 'warning'); btn.disabled = false; return; }
    let updated = 0;
    let skipped = 0;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const seiyuu = Array.isArray(a.seiyuu) ? a.seiyuu : [];
      if (!seiyuu.some((s) => !s.charImage && s.character)) { skipped++; continue; }
      toast('Lấy ảnh nhân vật: ' + (i + 1) + '/' + list.length + ' — ' + (a.title || ''), 'info');
      try {
        let id = null;
        let cast = [];
        try { id = await anilistFindIdByTitle(a.title); } catch (_e) { /* AniList lỗi → thử Jikan */ }
        if (id) {
          cast = await anilistFetchCast(id);
        } else {
          // AniList tạm ngừng → thử Jikan/MAL (có seiyuu + ảnh nhân vật)
          try { cast = await jikanFindAndCast(a.title); } catch (_e) { /* bỏ qua */ }
        }
        if (!cast.length) { await sleep(350); continue; }
        const keyed = new Map();
        cast.forEach((c) => { if (c.character) keyed.set(c.character.trim().toLowerCase(), c); });
        let changed = false;
        const next = seiyuu.map((s) => {
          if (s.charImage || !s.character) return s;
          const c = keyed.get(String(s.character).trim().toLowerCase());
          if (c && c.charImage) { changed = true; return { ...s, charImage: c.charImage }; }
          return s;
        });
        if (changed) {
          const { error } = await State.supabase.from('animes').update({ seiyuu: next }).eq('id', a.id);
          if (!error) { a.seiyuu = next; updated++; }
        }
      } catch (err) {
        console.warn('Lỗi backfill ảnh nhân vật cho', a.title, err);
      }
      await sleep(600);
    }
    btn.disabled = false;
    renderAnimeGrid();
    toast('Xong! Đã bổ sung ảnh nhân vật cho ' + updated + ' anime' + (skipped ? ' (bỏ qua ' + skipped + ' đã có/không có nhân vật)' : '') + '.', 'success', 6000);
  }

  // Nút "Lấy liên kết": CHỈ chạy trên anime ĐANG ĐƯỢC CHỌN (tick checkbox) —
  // nhóm "ext" (Official Site, Wikipedia...) bị ghi đè bằng data mới (AniList → fallback Jikan/MAL),
  // nhóm "link khác" (streaming...) được giữ nguyên; lưu vào cột links (jsonb) để khách xem instant.
  async function backfillExternalLinks() {
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return; }
    const btn = $('#backfillLinksBtn');
    if (!btn || btn.disabled) return;
    const ids = Array.from(State.adminSelectedAnime);
    if (!ids.length) { toast('Hãy chọn ít nhất 1 anime trước.', 'warning', 4000); return; }
    const list = ids.map((id) => State.animes.find((a) => String(a.id) === String(id))).filter(Boolean);
    if (!list.length) { toast('Anime đã chọn không còn trong danh sách.', 'warning'); return; }
    btn.disabled = true;
    let updated = 0;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      toast('Lấy liên kết: ' + (i + 1) + '/' + list.length + ' — ' + (a.title || ''), 'info');
      try {
        let result = null;
        // 1) AniList: tìm id theo từng tên ứng viên
        let anilistId = null;
        for (const q of extLinkQueryCandidates(a)) {
          try { anilistId = await anilistFindIdByTitle(q); } catch (_e) { anilistId = null; }
          if (anilistId) break;
        }
        if (anilistId) {
          try { result = await anilistFetchExternalLinks(anilistId); } catch (_e) { result = null; }
        }
        // 2) Fallback Jikan/MAL (AniList lỗi hoặc liên kết rỗng)
        if (!result || !result.links.length) {
          for (const q of extLinkQueryCandidates(a)) {
            try {
              result = mergeExtLinks(result, await jikanFetchExternalLinks(q));
              break;
            } catch (_e) { /* thử tên kế tiếp */ }
          }
        }
        if (!result || !result.links.length) { await sleep(350); continue; }
        const merged = mergeLinksByKind(a.links, result.links);
        const { error } = await State.supabase.from('animes').update({ links: merged }).eq('id', a.id);
        if (!error) { a.links = merged; updated++; }
      } catch (err) {
        console.warn('Lỗi backfill liên kết cho', a.title, err);
      }
      await sleep(600); // nghỉ giữa các anime — tránh rate-limit AniList/Jikan
    }
    btn.disabled = false;
    toast('Xong! Đã cập nhật liên kết cho ' + updated + ' anime (giữ nguyên nhóm "link khác").', 'success', 6000);
  }

  // Lấy toàn bộ thông tin bổ sung từ AniList — CHỈ chạy trên anime ĐANG ĐƯỢC CHỌN
  // (tên Romaji/Native, synonyms, ngày phát hành, mùa, nguồn, hashtag, producers) — chạy từ từ tránh rate-limit.
  async function backfillAnimeData() {
    if (!State.isAdmin) { toast('Bạn không có quyền.', 'error'); return; }
    const btn = $('#backfillDataBtn');
    if (!btn || btn.disabled) return;
    const ids = Array.from(State.adminSelectedAnime);
    if (!ids.length) { toast('Hãy chọn ít nhất 1 anime trước.', 'warning', 4000); return; }
    const list = ids.map((id) => State.animes.find((a) => String(a.id) === String(id))).filter(Boolean);
    if (!list.length) { toast('Anime đã chọn không còn trong danh sách.', 'warning'); return; }
    btn.disabled = true;
    let updated = 0;
    let skipped = 0;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      // Bỏ qua nếu anime đã Hoàn thành và đã có đầy đủ thông tin cơ bản
      if (a.status === 'Hoàn thành' && a.title_native && a.season && a.start_date && a.source) {
        skipped++; continue;
      }
      toast('Cập nhật dữ liệu AniList: ' + (i + 1) + '/' + list.length + ' — ' + (a.title || ''), 'info');
      try {
        const media = await anilistFindMediaByTitle(a.title);
        if (!media) { await sleep(400); continue; }
        const mainStudio = anilistMainStudio(media);
        const producers = anilistProducers(media).filter((p) => p !== mainStudio);
        const patch = {
          title_romaji: (media.title && media.title.romaji) || a.title_romaji || '',
          title_native: (media.title && media.title.native) || a.title_native || '',
          // title_synonyms: chỉ lấy lúc auto-fill đầu tiên — backfill không ghi đè "tên khác"
          start_date: anilistDateStr(media.startDate) || a.start_date || '',
          end_date: anilistDateStr(media.endDate) || a.end_date || '',
          season: mapAnilistSeason(media.season) || a.season || '',
          source: mapAnilistSource(media.source) || a.source || '',
          hashtag: media.hashtag || a.hashtag || '',
          // Studio chính: chỉ ghi đè nếu chưa có studio
          producers
        };
        // Cập nhật trạng thái phát hành từ AniList (Đang chiếu / Sắp chiếu / Hoàn thành)
        if (media.status === 'RELEASING') patch.status = 'Đang chiếu';
        else if (media.status === 'NOT_YET_RELEASED') patch.status = 'Sắp chiếu';
        else if (media.status === 'FINISHED') patch.status = 'Hoàn thành';
        // Số tập: cập nhật nếu AniList có dữ liệu
        if (media.episodes != null) {
          patch.total_episodes = media.episodes;
        }
        // Đánh giá cộng đồng: cập nhật nếu AniList có averageScore (thang 100 → 10)
        if (media.averageScore != null) {
          patch.rating = Math.round((media.averageScore / 10) * 10) / 10;
        }
        // Tags: chỉ cập nhật nếu anime chưa có tag (tránh ghi đè tag admin chỉnh tay)
        const mediaTags = (Array.isArray(media.tags) ? media.tags : [])
          .filter((t) => t && t.name && !t.isMediaSpoiler && !t.isGeneralSpoiler)
          .map((t) => ({ name: String(t.name).trim(), rank: Number(t.rank) || 0, spoiler: false }));
        if (mediaTags.length && (!Array.isArray(a.tags) || !a.tags.length)) patch.tags = mediaTags;
        if (!a.studio) patch.studio = mainStudio;
        // Liên kết: chỉ ghi đè nhóm ext, giữ nguyên nhóm "link khác" (other)
        const freshLinks = anilistLinksFromMedia(media);
        if (freshLinks.length) patch.links = mergeLinksByKind(a.links, freshLinks);
        const { error } = await State.supabase.from('animes').update(patch).eq('id', a.id);
        if (!error) {
          Object.assign(a, patch);
          updated++;
        }
      } catch (err) {
        console.warn('Lỗi backfill dữ liệu AniList cho', a.title, err);
      }
      await sleep(600);
    }
    btn.disabled = false;
    renderAnimeGrid();
    toast('Xong! Đã cập nhật dữ liệu AniList cho ' + updated + ' anime' + (skipped ? ' (bỏ qua ' + skipped + ' đã có đầy đủ)' : '') + '.', 'success', 6000);
  }

  // Tìm Media AniList theo tên (kèm toàn bộ thông tin bổ sung) — dùng cho backfill dữ liệu
  async function anilistFindMediaByTitle(title) {
    const gql = 'query ($search: String) { Page(page: 1, perPage: 1) { media(search: $search, type: ANIME, isAdult: false) { id title { romaji english native } synonyms startDate { year month day } endDate { year month day } season source hashtag status episodes averageScore studios(isMain: true) { nodes { id name isAnimationStudio } } tags { name rank isMediaSpoiler isGeneralSpoiler } externalLinks { site url color icon type } } } }';
    const data = await anilistGraphQL(gql, { search: title });
    const m = data && data.data && data.data.Page && data.data.Page.media;
    if (m && m[0]) return m[0];
    // AniList đang lỗi → fallback Jikan, rồi Kitsu (1 kết quả tốt nhất)
    try {
      const url = 'https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(title) + '&limit=1&sfw=true';
      const res = await fetch(url, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const body = await res.json();
        const j = body && body.data && body.data[0];
        if (j) return mapJikanToAnilistShape(j);
      }
    } catch (_e) { /* thử Kitsu */ }
    try {
      const url = 'https://kitsu.app/api/edge/anime?filter[text]=' + encodeURIComponent(title) + '&page[limit]=1&page[offset]=0&include=genres';
      const res = await fetch(url, { headers: { 'Accept': 'application/vnd.api+json' }, signal: AbortSignal.timeout(6000) });
      if (!res.ok) return null;
      const body = await res.json();
      const genresMap = new Map();
      for (const inc of (body && body.included) || []) {
        if (inc.type === 'genres') genresMap.set(String(inc.id), (inc.attributes && inc.attributes.name) || '');
      }
      const k = body && body.data && body.data[0];
      return k ? mapKitsuToAnilistShape(k, genresMap) : null;
    } catch (_e) {
      return null;
    }
  }

  // Chuyển object ngày {year,month,day} → chuỗi YYYY-MM-DD ('' nếu thiếu)
  function anilistDateStr(d) {
    if (!d || !d.year) return '';
    const m = d.month != null ? String(d.month).padStart(2, '0') : '01';
    const day = d.day != null ? String(d.day).padStart(2, '0') : '01';
    return d.year + '-' + m + '-' + day;
  }

  // Map mùa AniList → tiếng Việt
  function mapAnilistSeason(s) {
    const map = { 'WINTER': 'Đông', 'SPRING': 'Xuân', 'SUMMER': 'Hạ', 'FALL': 'Thu' };
    return map[s] || '';
  }

  // Map nguồn AniList → nhãn dễ đọc
  function mapAnilistSource(s) {
    const map = {
      'ORIGINAL': 'Nguyên tác',
      'MANGA': 'Manga',
      'LIGHT_NOVEL': 'Light Novel',
      'VISUAL_NOVEL': 'Visual Novel',
      'VIDEO_GAME': 'Video Game',
      'OTHER': 'Khác',
      'OTHER_MEDIA': 'Phương tiện khác',
      'NOVEL': 'Tiểu thuyết',
      'WEB_MANGA': 'Web Manga',
      'WEB_NOVEL': 'Web Novel',
      'GAME': 'Trò chơi',
      'COMIC': 'Comic',
      'MUSIC': 'Âm nhạc',
      'PICTURE_BOOK': 'Picture Book',
      'RADIO': 'Radio',
      'THEATRE': 'Kịch'
    };
    return map[s] || s || '';
  }

  // Tên studio animation chính (main) — ưu tiên isAnimationStudio, nếu không có thì lấy node đầu
  function anilistMainStudio(it) {
    const nodes = (it.studios && it.studios.nodes) || [];
    if (!nodes.length) return '';
    const anim = nodes.find((n) => n && n.isAnimationStudio);
    return (anim && anim.name) || nodes[0].name || '';
  }

  // Toàn bộ studio (kể cả main) → mảng tên, ưu tiên animation studio
  function anilistProducers(it) {
    const nodes = (it.studios && it.studios.nodes) || [];
    return nodes.map((n) => (n && n.name) || '').filter(Boolean);
  }

  // Điền dữ liệu AniList vào form + fetch seiyuu + ảnh nhân vật
  async function applyAnilistToForm(it) {
    if (!it) return;
    const mainStudio = anilistMainStudio(it);
    const producers = anilistProducers(it);
    const producersNoMain = producers.filter((p) => p !== mainStudio);
    $('#af_title').value = (it.title && (it.title.english || it.title.romaji)) || '';
    $('#af_title_romaji').value = (it.title && it.title.romaji) || '';
    $('#af_title_native').value = (it.title && it.title.native) || '';
    const synArr = Array.isArray(it.synonyms) ? it.synonyms : ((it.title && Array.isArray(it.title.synonyms)) ? it.title.synonyms : []);
    $('#af_title_synonyms').value = cleanAltTitles(synArr).join(', ');
    $('#af_start_date').value = anilistDateStr(it.startDate);
    $('#af_end_date').value = anilistDateStr(it.endDate);
    $('#af_season').value = mapAnilistSeason(it.season);
    $('#af_source').value = mapAnilistSource(it.source);
    $('#af_hashtag').value = it.hashtag || '';
    $('#af_producers').value = producersNoMain.join(', ');
    $('#af_poster').value = (it.coverImage && (it.coverImage.extraLarge || it.coverImage.large)) || '';
    $('#af_synopsis').value = stripHtml(it.description || '');
    $('#af_status').value = mapAnilistStatus(it.status);
    $('#af_rating').value = it.averageScore != null ? Math.round((it.averageScore / 10) * 10) / 10 : 0;
    $('#af_year').value = it.seasonYear || '';
    $('#af_studio').value = mainStudio;
    $('#af_total_ep').value = it.episodes != null ? it.episodes : 0;
    $('#af_genres').value = (it.genres || []).join(', ');
    // Tags: lọc bỏ tag spoiler, lưu kèm rank để phục vụ sort hiển thị
    const tagsRaw = Array.isArray(it.tags) ? it.tags : [];
    const tagsClean = tagsRaw
      .filter((t) => t && t.name && !t.isMediaSpoiler && !t.isGeneralSpoiler)
      .map((t) => ({ name: String(t.name).trim(), rank: Number(t.rank) || 0, spoiler: false }));
    $('#af_tags').value = tagsClean.map((t) => t.name).join(', ');
    // Liên kết ngoài: ghi đè nhóm ext bằng data AniList, giữ nguyên nhóm other đã có;
    // path Jikan/Kitsu không có externalLinks → bỏ qua (Jikan path tự lấy riêng bên dưới)
    if (Array.isArray(it.externalLinks)) {
      State.afLinks = mergeLinksByKind(State.afLinks, anilistLinksFromMedia(it));
      renderLinkEditors(State.afLinks);
    }

    updatePosterPreview();

    // Fetch seiyuu + ảnh nhân vật: AniList nếu đang chạy; item Jikan thì qua Jikan/MAL (Kitsu không có cast đầy đủ)
    if (it._src === 'jikan') {
      toast('Đang tải dàn Seiyuu (Jikan/MAL)...', 'info', 1200);
      try {
        const voices = await jikanFetchCast(it.id);
        if (voices.length) renderSeiyuuEditors(voices);
      } catch (_e) { /* bỏ qua lỗi seiyuu */ }
      // Lấy luôn liên kết (gồm link khác/streaming) từ Jikan cho lần đầu nhập liệu
      try {
        const jl = await jikanFetchExternalLinks(($('#af_title').value || it.title || '').trim());
        if (jl && jl.links.length) {
          State.afLinks = mergeLinksByKind(State.afLinks, jl.links);
          renderLinkEditors(State.afLinks);
        }
      } catch (_e) { /* bỏ qua lỗi links */ }
      return;
    }
    if (it._src === 'kitsu') return;
    toast('Đang tải dàn Seiyuu + ảnh nhân vật...', 'info', 1200);
    try {
      const voices = await anilistFetchCast(it.id);
      if (voices.length) renderSeiyuuEditors(voices);
    } catch (_e) { /* bỏ qua lỗi seiyuu */ }
  }

  // Xoá thẻ HTML (AniList trả description dạng rich text)
  function stripHtml(html) {
    const t = document.createElement('textarea');
    t.innerHTML = String(html || '');
    return t.value;
  }

  function mapAnilistStatus(s) {
    const map = {
      'RELEASING': 'Đang chiếu',
      'FINISHED': 'Hoàn thành',
      'NOT_YET_RELEASED': 'Sắp chiếu',
      'CANCELLED': 'Tạm ngưng',
      'HIATUS': 'Tạm ngưng'
    };
    return map[s] || 'Đang chiếu';
  }

  /* ──────────────────────────────────────────────────────
     18. BACKUP — EXPORT JSON
     ────────────────────────────────────────────────────── */
  async function exportBackup() {
    if (!State.isAdmin) return;
    const btn = $('#exportBackupBtn');
    btn.disabled = true;
    btn.textContent = 'Đang xuất...';
    try {
      const [aR, sR, cR] = await Promise.all([
        State.supabase.from('animes').select('*'),
        State.supabase.from('songs').select('*'),
        State.supabase.from('comments').select('*')
      ]);
      const backup = {
        app: 'KullAnime',
        version: 1,
        exported_at: new Date().toISOString(),
        animes: aR.data || [],
        songs: sR.data || [],
        comments: cR.data || []
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kullanime-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('Đã xuất backup ✅', 'success');
    } catch (err) {
      toast('Xuất backup thất bại: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '📥 Export Backup JSON';
    }
  }

  /* ──────────────────────────────────────────────────────
     18b. BACKUP — IMPORT/RESTORE (khôi phục từ file JSON đã export)
     ────────────────────────────────────────────────────── */
  // Gọi hàm restore_comments (SECURITY DEFINER — bypass RLS, giữ nguyên user_id gốc).
  // Trả về số dòng đã chèn; trả về null nếu hàm CHƯA được tạo trong Supabase
  // (→ caller fallback lên đường upsert trực tiếp).
  async function tryRestoreCommentsRpc(rows) {
    const NOT_FOUND = /could not find the function|pgrst202|schema cache|does not exist|not found/i;
    try {
      const { data, error } = await State.supabase.rpc('restore_comments', { p_rows: rows });
      if (error) {
        if (NOT_FOUND.test(error.message || '')) return null;
        throw new Error(error.message);
      }
      return (data && data.inserted != null) ? Number(data.inserted) : rows.length;
    } catch (err) {
      if (NOT_FOUND.test((err && err.message) || '')) return null;
      throw err;
    }
  }

  async function importBackup(file) {
    if (!State.isAdmin) return;
    if (!file) return;
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch (err) {
      toast('File không đọc được (JSON lỗi): ' + err.message, 'error');
      return;
    }
    if (!backup || backup.app !== 'KullAnime') {
      toast('File không phải backup của KullAnime.', 'error');
      return;
    }
    const label = { comments: 'bình luận', animes: 'anime', songs: 'bài hát' };
    const sections = ['comments', 'animes', 'songs']
      .filter((k) => Array.isArray(backup[k]) && backup[k].length > 0);
    if (sections.length === 0) {
      toast('Backup không có dữ liệu nào để khôi phục.', 'warning');
      return;
    }
    const summary = sections.map((k) => label[k] + ': ' + backup[k].length).join(' · ');
    if (!confirm(
      'Khôi phục từ backup xuất lúc ' + (backup.exported_at || 'không rõ') + '?\n\n' +
      'Dữ liệu trong file: ' + summary + '\n\n' +
      'Chỉ chèn các bản ghi CÒN THIẾU vào Supabase — bản ghi đã tồn tại được giữ nguyên ' +
      '(không trùng lặp, không ghi đè, an toàn khi chạy lại).\nXác nhận?'
    )) return;
    const btn = $('#importBackupBtn');
    btn.disabled = true;
    btn.textContent = 'Đang khôi phục...';
    try {
      const done = [];
      for (const key of sections) {
        let rows = backup[key];
        // Bảng comments có trigger validate_comment_content: cha phải tồn tại trước khi chèn reply
        // → sắp xếp BÌNH LUẬN GỐC trước, reply sau (nếu không trigger chặn "bình luận gốc không tồn tại")
        if (key === 'comments') {
          rows = rows.filter((r) => !r.parent_id).concat(rows.filter((r) => r.parent_id));
          // ƯU TIÊN: gọi hàm restore_comments (SECURITY DEFINER — bypass RLS, giữ nguyên
          // user_id gốc). Hàm phải được tạo trước trong Supabase SQL Editor
          // (file restore_comments_fn.sql — chạy 1 lần).
          const rpcInserted = await tryRestoreCommentsRpc(rows);
          if (rpcInserted != null) {
            done.push(label[key] + ': ' + rpcInserted + '/' + rows.length);
            continue;
          }
          // Hàm chưa tồn tại → rơi xuống đường upsert trực tiếp bên dưới
        }
        let n = 0;
        // Cột title_tsv trên animes là GENERATED column (tự sinh từ title) → KHÔNG được
        // chèn trực tiếp: "cannot insert a non-DEFAULT value into column title_tsv"
        if (key === 'animes') {
          rows = rows.map((r) => { const c = Object.assign({}, r); delete c.title_tsv; return c; });
        }
        // Chia lô 100 bản ghi/lần gọi (giới hạn kích thước request của Supabase)
        for (let i = 0; i < rows.length; i += 100) {
          const chunk = rows.slice(i, i + 100);
          let { error } = await State.supabase.from(key)
            .upsert(chunk, { onConflict: 'id', ignoreDuplicates: true });
          // RLS chặn chèn user_id của người khác → thử 2 phương án theo thứ tự:
          //  1) user_id = admin hiện tại   2) bỏ hẳn user_id (null)
          //  (author_name giữ nguyên → tên hiển thị không đổi)
          if (error && /row-level security|permission denied|violates/i.test(error.message || '')) {
            let uid = null;
            try {
              const gu = await State.supabase.auth.getUser();
              uid = (gu && gu.data && gu.data.user) ? gu.data.user.id : null;
            } catch (_e) {}
            const r2 = await State.supabase.from(key)
              .upsert(chunk.map((r) => Object.assign({}, r, { user_id: uid })), { onConflict: 'id', ignoreDuplicates: true });
            error = r2.error;
            if (error && /row-level security|permission denied|violates/i.test(error.message || '')) {
              const r3 = await State.supabase.from(key)
                .upsert(chunk.map((r) => { const c = Object.assign({}, r); delete c.user_id; return c; }), { onConflict: 'id', ignoreDuplicates: true });
              error = r3.error;
            }
          }
          if (error) throw new Error('[' + key + '] ' + error.message + ' — Gợi ý: chạy file restore_comments_fn.sql trong Supabase SQL Editor (1 lần) rồi thử lại.');
          n += chunk.length;
        }
        done.push(label[key] + ': ' + n);
      }
      toast('Đã khôi phục ✅ (' + done.join(' · ') + ')', 'success', 5000);
      // Làm mới danh sách admin + dữ liệu công khai (bình luận/chat cache)
      State._adminCommentsCache = null;
      await renderAdminCommentList();
      renderAdminAnimeList();
      if (State.currentAnime) loadComments(State.currentAnime.id);
      loadGlobalChat(true);
    } catch (err) {
      toast('Khôi phục thất bại: ' + err.message, 'error', 6000);
    } finally {
      btn.disabled = false;
      btn.textContent = '📤 Import Backup (Khôi phục)';
    }
  }

  /* ──────────────────────────────────────────────────────
     19. EVENT BINDINGS (delegated handlers)
     ────────────────────────────────────────────────────── */
  function bindEvents() {
    // Brand (KullAnime / {user}Anime): CUỘN VỀ ĐẦU + XOÁ TOÀN BỘ BỘ LỌC
    // (không chuyển list — chuyển list bằng nút ⇄ kế bên tên brand)
    const brandBtn = $('#brandBtn');
    if (brandBtn) brandBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      resetAnimeFilters();
    });
    // Nút ⇄ kế bên tên brand: CHUYỂN QUA LẠI 2 list — KullAnime ⇄ {user}Anime
    const _bsw = $('#brandSwitchBtn');
    if (_bsw) _bsw.addEventListener('click', async () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (currentTabName() !== 'anime') switchTab('anime'); // list nằm ở tab Anime
      if (State.listMode === 'admin') {
        const target = State.myUsername || State.viewingUser || '';
        if (!target) { toast('Đăng nhập để mở "List anime của tôi" (hoặc mở link ?u=).', 'info', 4000); return; }
        resetAnimeFilters(true); // xoá bộ lọc, KHÔNG render lẻ — showListView render đúng 1 lần
        await showListView(target);
      } else {
        resetAnimeFilters(true);
        await showListView('');
      }
    });
    // Resize: đo lại bề rộng brand (tên dài có thể tràn/không còn tràn → bật/tắt chạy chữ)
    let _brandResizeT = null;
    window.addEventListener('resize', () => {
      clearTimeout(_brandResizeT);
      _brandResizeT = setTimeout(() => updateBrand(), 250);
    });

    // Tab Section (Anime / Music) — work với .main-nav có [data-tab]
    const mainNav = $('.main-nav');
    // inject liquid-glass indicator cho Anime/Song nếu chưa có
    if (mainNav && !mainNav.querySelector('.nav-ind')) {
      const ind = document.createElement('span');
      ind.className = 'nav-ind';
      ind.setAttribute('aria-hidden', 'true');
      mainNav.insertBefore(ind, mainNav.firstChild);
    }
    mainNav.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]');
      if (btn) switchTab(btn.dataset.tab);
    });

    // Mở modal anime khi click card + nút trạng thái nhanh (admin)
    $('#animeGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.anime-card');
      if (!card || !card.dataset.id) return;

      // Nút điểm ♥ ở meta: bấm để mở popup chấm điểm ♥ (menu 10 tim, không mở modal)
      const hBtn = e.target.closest('.card-heart-btn');
      if (hBtn) {
        e.__popOpened = true;
        openHeartPop(hBtn, card.dataset.id);
        return;
      }

      const q = e.target.closest('[data-quick]');
      if (q) {
        handleCardQuick(e, q.dataset.quick, card.dataset.id, q);
        return;
      }
      const a = findGridAnime(card.dataset.id);
      if (a) openAnimeDetail(a);
    });

    // Click thể loại / diễn viên trong modal anime → tìm anime theo từ đó
    const detailEl = $('#animeDetail');
    if (detailEl) {
      detailEl.addEventListener('click', (e) => {
        const target = e.target.closest('[data-search]');
        if (!target) return;
        const term = (target.dataset.search || '').trim();
        if (!term) return;
        closeModal('animeModal');
        switchTab('anime');
        const as = $('#animeSearch');
        if (as) as.value = term;
        const stf = $('#statusFilter');
        if (stf) stf.value = 'all';
        const mSf0 = $('#myStatusFilter');
        if (mSf0) mSf0.value = 'all';
        const srt = $('#sortFilter');
        if (srt) srt.value = 'recent';
        State.animeSortMode = 'recent';
        State.animeSortDir = 'desc';
        State.animePage = 1;
        updateSortDirBtn();
        syncSortFilterUI();
        renderAnimeGrid();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    // Lọc & sắp xếp anime đã render sẵn qua renderAnimeGrid()
    // Đổi bộ lọc/tìm kiếm/sắp xếp → luôn quay về trang 1 (resetAnimePageAndRender)
    const as = $('#animeSearch');
    if (as) as.addEventListener('input', debounce(resetAnimePageAndRender, 180));
    const stf = $('#statusFilter');
    if (stf) stf.addEventListener('change', resetAnimePageAndRender);
    const srt = $('#sortFilter');
    if (srt) srt.addEventListener('change', () => {
      // Dropdown chung: value "st:X" = LỌC NHANH trạng thái xem (dùng chung #myStatusFilter,
      // sắp xếp giữ Gần đây); value còn lại = chế độ SẮP XẾP (xoá lọc trạng thái để 1 ô 1 nghĩa).
      const v = srt.value;
      if (v.indexOf('st:') === 0) {
        const st = v.slice(3);
        const mSf2 = $('#myStatusFilter');
        if (mSf2) mSf2.value = st;
        State.animeSortMode = 'recent';
        State.animeSortDir = 'desc';
        updateSortDirBtn();
        updateFilterBadge();
      } else {
        const mSf3 = $('#myStatusFilter');
        if (mSf3) mSf3.value = 'all';
        // Chọn chế độ sắp xếp khác → đặt lại chiều mặc định (tên A-Z tăng dần, còn lại giảm dần)
        State.animeSortMode = v;
        State.animeSortDir = v === 'title' ? 'asc' : 'desc';
        updateSortDirBtn();
        updateFilterBadge();
      }
      fitSortFilter();
      resetAnimePageAndRender();
    });
    fitSortFilter();
    syncSortFilterUI();
    // Nút đảo chiều sắp xếp (▼/▲): bấm lại → đảo ngược thứ tự hiện tại
    const sdb = $('#sortDirBtn');
    if (sdb) sdb.addEventListener('click', () => {
      State.animeSortDir = State.animeSortDir === 'desc' ? 'asc' : 'desc';
      updateSortDirBtn();
      resetAnimePageAndRender();
    });
    // Nút "Now": lọc anime MÙA HIỆN TẠI — bấm 1 lần để bật, bấm lại để bỏ lọc.
    // Trạng thái lưu localStorage nên lần sau quay lại web vẫn giữ lựa chọn.
    // Đồng thời đồng bộ ?now=1 lên URL để copy link gửi người khác vẫn tự bật.
    const nowBtn = $('#seasonNowBtn');
    if (nowBtn) nowBtn.addEventListener('click', () => {
      State.seasonNow = !State.seasonNow;
      try { localStorage.setItem(SEASON_NOW_KEY, State.seasonNow ? '1' : '0'); } catch (_e) { /* ignore */ }
      renderSeasonNowBtn();
      syncSeasonNowURL();
      resetAnimePageAndRender();
    });
    renderSeasonNowBtn(); // đồng bộ giao diện với trạng thái đã lưu từ lần truy cập trước
    // Nút 🔄️ đổi ngôn ngữ tên card (English ⇄ Romaji) — nằm bên trái nút hiệu ứng nền.
    // Có romaji (khác title) thì lấy romaji làm tên chính, không có thì giữ nguyên;
    // bấm lại thì về English. Chỉ render lại TRANG HIỆN TẠI (~10-24 card) nên dù
    // 1000+ anime vẫn tức thì, KHÔNG reload trang, KHÔNG mất filter/search/sort/page.
    const titleLangBtn = $('#titleLangToggle');
    if (titleLangBtn) titleLangBtn.addEventListener('click', () => {
      State.titleLang = State.titleLang === 'romaji' ? 'en' : 'romaji';
      try { localStorage.setItem(TITLELANG_KEY, State.titleLang); } catch (_e) { /* ignore */ }
      renderTitleLangBtn();
      renderAnimeGrid();
    });
    renderTitleLangBtn(); // đồng bộ giao diện với chế độ đã lưu từ lần truy cập trước
    // Nút ✕ xoá toàn bộ bộ lọc (kế bên ô tìm kiếm)
    const cfb = $('#clearFiltersBtn');
    if (cfb) cfb.addEventListener('click', resetAnimeFilters);
    const gFil = $('#genreFilter');
    if (gFil) gFil.addEventListener('change', resetAnimePageAndRender);
    const tFil = $('#tagFilter');
    if (tFil) tFil.addEventListener('change', resetAnimePageAndRender);
    const mSf = $('#myStatusFilter');
    if (mSf) mSf.addEventListener('change', () => { syncSortFilterUI(); resetAnimePageAndRender(); });
    const sFil = $('#seasonFilter');
    if (sFil) sFil.addEventListener('change', resetAnimePageAndRender);
    const yFil = $('#yearFilter');
    if (yFil) yFil.addEventListener('change', resetAnimePageAndRender);
    // Nút bộ lọc nâng cao 🔽 — mở/đóng POPUP bộ lọc nổi đè lên lưới (không đẩy layout
    // → lưới KHÔNG render lại khi mở/đóng → không chớp chớp)
    const ftb = $('#filterToggleBtn');
    const advP = $('#filterAdvanced');
    if (ftb && advP) {
      ftb.addEventListener('click', () => {
        const open = advP.classList.toggle('open');
        ftb.classList.toggle('open', open);
        updateFilterBadge();
      });
      // Bấm ra ngoài popup (và ngoài nút 🔽) → tự đóng
      document.addEventListener('click', (e) => {
        if (!advP.classList.contains('open')) return;
        if (advP.contains(e.target) || ftb.contains(e.target)) return;
        advP.classList.remove('open');
        ftb.classList.remove('open');
        updateFilterBadge();
      });
    }
    // Thanh phân trang anime (delegate trên wrap): mũi tên ‹ › + ô trang hiện tại (gõ số + Enter)
    const apWrap = $('#animePagination');
    const jumpAnimeToInput = () => {
      const input = apWrap && apWrap.querySelector('.anime-page-input');
      if (!input) return;
      const total = parseInt(input.dataset.total, 10) || 1;
      let p = parseInt(input.value, 10);
      if (!Number.isFinite(p)) { input.value = State.animePage; return; } // ô rỗng/sai → giữ nguyên
      p = Math.min(Math.max(1, p), total); // kẹp về [1, tổng số trang]
      if (p === State.animePage) { input.value = p; return; }
      State.animePage = p;
      renderAnimeGrid();
      const gridEl = $('#animeGrid');
      if (gridEl && gridEl.scrollIntoView) gridEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    if (apWrap) apWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-apage]');
      if (!btn || btn.disabled) return;
      const p = parseInt(btn.dataset.apage, 10) || 1;
      if (p === State.animePage) return;
      State.animePage = p;
      renderAnimeGrid();
      // Đổi trang → cuộn về đầu lưới để người dùng thấy nội dung trang mới
      const gridEl = $('#animeGrid');
      if (gridEl && gridEl.scrollIntoView) gridEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    if (apWrap) {
      // Enter trong ô nhập → nhảy tới trang đã gõ (chặn submit nếu lỡ nằm trong form)
      apWrap.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('anime-page-input')) {
          e.preventDefault();
          jumpAnimeToInput();
        }
      });
      // Focus ô nhập → bôi sáng số sẵn để gõ đè ngay
      apWrap.addEventListener('focusin', (e) => {
        if (e.target.classList && e.target.classList.contains('anime-page-input')) e.target.select();
      });
      // Rời ô mà không bấm Enter → hoàn số về trang hiện tại (chỉ Enter mới chuyển trang)
      apWrap.addEventListener('focusout', (e) => {
        if (e.target.classList && e.target.classList.contains('anime-page-input')) {
          const p = parseInt(e.target.value, 10);
          if (!Number.isFinite(p) || p !== State.animePage) e.target.value = State.animePage;
        }
      });
    }
    // Thay đổi kích thước cửa sổ → số cột lưới đổi theo → tính lại số anime/trang (debounce).
    // Chỉ render khi tab Anime đang mở (lưới ẩn thì không đo được số cột; switchTab sẽ render lại khi quay về).
    let animeResizeTimer = null;
    window.addEventListener('resize', () => {
      if (!document.querySelector('.tab-panel.active[data-panel="anime"]')) return;
      clearTimeout(animeResizeTimer);
      animeResizeTimer = setTimeout(() => {
        // Chỉ render lại khi số anime/trang THỰC SỰ thay đổi — tránh chớp chớp khi
        // cuộn trên mobile (thanh địa bàn ẩn/hiện cũng bắn resize nhưng không đổi cột/hàng)
        const per = getAnimePerPage();
        if (per !== State.animeLastPerPage) renderAnimeGrid(true);
      }, 200);
    });
    const songLoadMore = $('#songLoadMoreBtn');
    if (songLoadMore) songLoadMore.addEventListener('click', () => {
      State.songVisible += 15;
      renderSongList();
    });

    // Danh sách file .ass: tìm kiếm + click để phát theo YouTube ID
    const assSearch = $('#assSearch');
    if (assSearch) assSearch.addEventListener('input', (e) => {
      State.assQuery = e.target.value;
      renderAssStatus();
    });
    const assList = $('#assFileList');
    if (assList) {
      assList.addEventListener('click', (e) => {
        const item = e.target.closest('.ass-file-item[data-ass]');
        if (!item) return;
        const file = State.subsFiles.find((f) => f.name === item.dataset.ass);
        if (file) playAssSub(file);
      });
      assList.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const item = e.target.closest('.ass-file-item[data-ass]');
        if (!item) return;
        e.preventDefault();
        const file = State.subsFiles.find((f) => f.name === item.dataset.ass);
        if (file) playAssSub(file);
      });
    }

    // Bật/tắt phụ đề .ass
    const subsToggle = $('#subsToggle');
    if (subsToggle) {
      subsToggle.addEventListener('click', () => {
        if (State.subtitles.length === 0) return;
        State.subsEnabled = !State.subsEnabled;
        if (State.subsEnabled) startSubtitleTicker();
        else stopSubtitleTicker();
        updateSubsToggleUI();
      });
    }

    // Tua video khi click vao thanh tien trinh
    const vpTrack = $('#vpTrack');
    if (vpTrack) {
      vpTrack.addEventListener('click', (e) => {
        if (!State.ytDuration || State.ytDuration <= 0) return;
        const rect = vpTrack.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const pct = Math.max(0, Math.min(1, x / rect.width));
        ytSeekTo(pct * State.ytDuration);
        updateVideoProgress();
      });
    }

    // SUB ⚙️ — mở popup cài đặt phụ đề (nút trong thanh tiến trình + nút trong khung video)
    const videoSubSettingsBtn = $('#videoSubSettingsBtn');
    const videoSubSettingsBtn2 = $('#videoSubSettingsBtn2');
    const setupSubSettingsClick = (btn) => {
      if (btn) btn.addEventListener('click', (e) => {
        e.stopPropagation();
        _lastSubBtn = btn;   // luu nut da nhan de xac dinh vi tri menu
        toggleSubPopup();
      });
    };
    setupSubSettingsClick(videoSubSettingsBtn);
    setupSubSettingsClick(videoSubSettingsBtn2);

    // Nút phóng to video full màn hình + cập nhật icon khi vào/thoát fullscreen
    const videoFsBtn = $('#videoFullscreenBtn');
    if (videoFsBtn) {
      videoFsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleVideoFullscreen();
      });
    }
    document.addEventListener('fullscreenchange', () => { updateVideoFsIcon(); if (document.fullscreenElement) lockLandscapeOnFullscreen(); updateSubPanelPosition(); });
    document.addEventListener('webkitfullscreenchange', () => { updateVideoFsIcon(); if (document.fullscreenElement) lockLandscapeOnFullscreen(); updateSubPanelPosition(); }); // Safari
    // Nút fullscreen: tự ẩn khi nhàn rỗi (cả trong/ngoài fullscreen) + hiện khi chạm/rê gần mép trên
    initVideoFsAutohide();

    // Nút fullscreen trong nhóm pc-subs (kế bên trái nút bật/tắt phụ đề)
    const pcSubsFsBtn = $('#pcSubsFsBtn');
    if (pcSubsFsBtn) {
      pcSubsFsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleVideoFullscreen();
      });
    }

    // Điều khiển player: lùi / phát-tạm dừng / kế tiếp / tự động / ngẫu nhiên
    const pcPrev = $('#pcPrev');
    if (pcPrev) pcPrev.addEventListener('click', playPrevSong);
    const pcPlay = $('#pcPlay');
    if (pcPlay) pcPlay.addEventListener('click', togglePlay);
    const pcNext = $('#pcNext');
    if (pcNext) pcNext.addEventListener('click', playNextSong);
    const pcAutoRepeat = $('#pcAutoRepeat');
    if (pcAutoRepeat) pcAutoRepeat.addEventListener('click', () => {
      // Chu kỳ 3 trạng thái: Tắt → Chỉ lặp 1 → Chỉ tự động chuyển → Tắt
      if (State.repeat) { State.repeat = false; State.autoNext = true; }        // lặp 1 → tự động
      else if (State.autoNext) { State.autoNext = false; }                      // tự động → tắt
      else { State.repeat = true; State.autoNext = false; }                     // tắt → lặp 1
      savePlayerPrefs(); updatePlayerControlsUI();
    });
    const pcShuffle = $('#pcShuffle');
    if (pcShuffle) pcShuffle.addEventListener('click', () => { State.shuffle = !State.shuffle; savePlayerPrefs(); updatePlayerControlsUI(); });

    // Bình luận: gửi & captcha & toolbar (bold/italic/.../) + paste tự xử lý link/ảnh
    $('#submitCommentBtn').addEventListener('click', submitComment);
    const _canc = $('#replyIndicatorCancel');
    if (_canc) _canc.addEventListener('click', cancelReply);
    $('#captchaRefresh').addEventListener('click', newCaptcha);
    const _commentQuoteCancel = $('#commentQuoteCancel');
    if (_commentQuoteCancel) _commentQuoteCancel.addEventListener('click', clearCommentQuote);
    $$('#composer .tb-btn[data-fmt]').forEach((btn) => {
      btn.addEventListener('click', () => applyFormat(btn.dataset.fmt));
    });
    const commentBox = $('#commentBox');
    if (commentBox) {
      commentBox.addEventListener('paste', (e) => onSmartPaste(e, commentBox));
      commentBox.addEventListener('input', () => autoResizeComposer(commentBox));
      // Bình luận: thu gọn ô nhập lại 1 dòng khi không còn soạn thảo (blur ra ngoài composer)
      commentBox.addEventListener('blur', () => {
        setTimeout(() => {
          const comp = commentBox.closest('.composer');
          if (!comp || !comp.matches(':focus-within')) {
            commentBox.style.height = '';
            commentBox.style.overflowY = 'hidden';
          }
        }, 140);
      });
      // Mở rộng ngay khi vừa bấm vào (nếu còn chữ từ lần trước vẫn giãn đúng nội dung)
      commentBox.addEventListener('focus', () => autoResizeComposer(commentBox));
      autoResizeComposer(commentBox);
    }
    $('#uploadImgInput').addEventListener('change', handleImageUpload);
    $('#uploadImgBtn').addEventListener('click', () => $('#uploadImgInput').click());
    const _oldCommentLoadMore = $('#commentLoadMoreBtn');
    if (_oldCommentLoadMore) _oldCommentLoadMore.remove();
    // Thanh phân trang bình luận (5/trang) — delegate trên modal
    const cpWrap = $('#commentPagination');
    const jumpCommentToInput = () => {
      const input = cpWrap && cpWrap.querySelector('.comment-page-input');
      if (!input) return;
      const total = parseInt(input.dataset.total, 10) || 1;
      let p = parseInt(input.value, 10);
      if (!Number.isFinite(p)) { input.value = State.commentPage; return; } // ô rỗng/sai → giữ nguyên
      p = Math.min(Math.max(1, p), total); // kẹp về [1, tổng số trang]
      if (p === State.commentPage) { input.value = p; return; }
      State.commentPage = p;
      renderCommentList();
    };
    if (cpWrap && cpWrap._bound) cpWrap.removeEventListener('click', cpWrap._bound);
    if (cpWrap) {
      const onCommentPageClick = (e) => {
        const btn = e.target.closest('[data-cpage]');
        if (!btn || btn.disabled) return;
        State.commentPage = parseInt(btn.dataset.cpage, 10) || 1;
        renderCommentList();
      };
      cpWrap.addEventListener('click', onCommentPageClick);
      cpWrap._bound = onCommentPageClick;
      // Enter trong ô nhập → nhảy tới trang đã gõ (chặn submit nếu lỡ nằm trong form)
      if (cpWrap._boundKey) cpWrap.removeEventListener('keydown', cpWrap._boundKey);
      const onCommentPageKey = (e) => {
        if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('comment-page-input')) {
          e.preventDefault();
          jumpCommentToInput();
        }
      };
      cpWrap.addEventListener('keydown', onCommentPageKey);
      cpWrap._boundKey = onCommentPageKey;
      // Focus ô nhập → bôi sáng số sẵn để gõ đè ngay; rời ô không Enter → hoàn về trang hiện tại
      if (!cpWrap._focusWired) {
        cpWrap.addEventListener('focusin', (e) => {
          if (e.target.classList && e.target.classList.contains('comment-page-input')) e.target.select();
        });
        cpWrap.addEventListener('focusout', (e) => {
          if (e.target.classList && e.target.classList.contains('comment-page-input')) {
            const p = parseInt(e.target.value, 10);
            if (!Number.isFinite(p) || p !== State.commentPage) e.target.value = State.commentPage;
          }
        });
        cpWrap._focusWired = true;
      }
    }

    // Chat chung (sticky dock): gửi & captcha & toolbar & paste & click nhãn anime & mở rộng
    $('#chatSendBtn').addEventListener('click', submitChat);
    $('#chatCaptchaRefresh').addEventListener('click', newChatCaptcha);
    const _chatQuoteCancel = $('#chatQuoteCancel');
    if (_chatQuoteCancel) _chatQuoteCancel.addEventListener('click', clearChatQuote);
    $$('#chatComposer [data-fmt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const box = $('#chatBox');
        applyFormatTo(box, btn.dataset.fmt);
      });
    });
    const chatBox = $('#chatBox');
    if (chatBox) {
      chatBox.addEventListener('paste', (e) => onSmartPaste(e, chatBox));
      chatBox.addEventListener('input', () => autoResizeComposer(chatBox));
      autoResizeComposer(chatBox);
    }
    // Khách: lưu tên hiển thị vào localStorage ngay khi gõ — lần truy cập sau
    // sẽ tự điền lại để nhận diện tin chat của chính mình. Đồng thời đồng bộ SONG SONG
    // 2 ô tên (chat ↔ bình luận): gõ ở ô nào thì ô kia cũng đổi theo, cùng một tên.
    ['chatAuthor', 'commentAuthor'].forEach((id) => {
      const el = $('#' + id);
      if (el) el.addEventListener('input', () => {
        if (State.isLoggedIn) return;
        saveGuestName(el.value);
        const otherEl = $('#' + (id === 'chatAuthor' ? 'commentAuthor' : 'chatAuthor'));
        if (otherEl && otherEl.value !== el.value) otherEl.value = el.value;
      });
    });
    $('#chatUploadImgInput').addEventListener('change', handleChatImageUpload);
    $('#chatUploadImgBtn').addEventListener('click', () => $('#chatUploadImgInput').click());
    $('#chatLoadMoreBtn').addEventListener('click', () => {
      State.chatVisible += 20;
      renderGlobalChat();
    });
    bindChatInfiniteScroll(); // cuộn lên đầu vùng tin → tự nạp thêm, khỏi bấm nút
    // Bật/tắt panel chat từ nút bong bóng (FAB)
    const chatFab = $('#chatFab');
    const chatClose = $('#chatCloseBtn');
    const toggleChatPanel = () => {
      State.chatExpanded = !State.chatExpanded;
      const panel = $('#chatDock');
      if (panel) panel.classList.toggle('hidden', !State.chatExpanded);
      if (chatFab) chatFab.setAttribute('aria-expanded', String(State.chatExpanded));
      const chatBox = $('#chatBox');
      if (State.chatExpanded) {
        renderGlobalChat();
        newChatCaptcha();
        // Mở panel: ô nhập về đúng 1 dòng rồi mới đo lại (tránh giữ chiều cao inline
        // từ lần gõ trước → lộ khoảng trống dưới ô nhập khi chưa focus).
        if (chatBox) { chatBox.style.height = 'auto'; if (document.activeElement === chatBox) chatBox.blur(); }
        autoResizeComposer(chatBox);
        scrollChatToBottom();
        // KHÔNG tự focus ô nhập → tránh bàn phím ảo tự bật trên điện thoại
      } else if (chatBox) {
        // Đóng panel: thu ô nhập về 1 dòng để lần mở sau không hở khoảng trống.
        chatBox.style.height = 'auto';
      }
    };
    if (chatFab) {
      chatFab.addEventListener('click', toggleChatPanel);
      chatFab.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleChatPanel(); }
      });
    }
    if (chatClose) chatClose.addEventListener('click', () => {
      if (State.chatExpanded) toggleChatPanel();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && State.chatExpanded) toggleChatPanel();
    });
    $('#chatDock').addEventListener('click', (e) => {
      // Bấm tên tác giả → mở list công khai ?u=username của user đó
      const auBtn = e.target.closest('[data-author-list]');
      if (auBtn) {
        e.preventDefault();
        openUserListFromName(auBtn.dataset.authorList);
        return;
      }
      // Click nhãn anime trong chat (cả preview lẫn list) → mở modal chi tiết
      const tag = e.target.closest('[data-anime-id]');
      if (tag) {
        e.preventDefault();
        const a = State.animes.find((x) => String(x.id) === String(tag.dataset.animeId));
        if (a) openAnimeDetail(a);
        return;
      }
      // Nút trả lời bằng trích dẫn (ai cũng dùng được, kể cả chưa đăng nhập)
      const q = e.target.closest('[data-quote-src]');
      if (q) {
        e.preventDefault();
        quoteIntoChat(q.dataset.quoteAuthor, q.dataset.quoteSrc);
        return;
      }
      // Nút xem thêm / thu gọn bình luận dài
      const tg = e.target.closest('.long-text-toggle');
      if (tg) { toggleLongText(tg); return; }
      // Admin actions trong chat
      const btn = e.target.closest('[data-cact2]');
      if (btn) handleChatAdminAction(btn.dataset.cact2, btn.dataset.id);
    });

    // Bấm bên ngoài khung chat → ẩn khung chat (nội dung đang nhập vẫn giữ lại)
    document.addEventListener('click', (e) => {
      if (!State.chatExpanded) return;
      if (e.target.closest('#chatDock') || e.target.closest('#chatFab')) return;
      if (State.chatExpanded) toggleChatPanel();
    });

    // Admin: mở panel
    $('#adminBtn').addEventListener('click', () => {
      openModal('adminModal');
      renderAdminAnimeList();
      renderAdminSongList();
      State._adminCommentsCache = null; // nạp lại danh sách bình luận
      renderAdminCommentList();
      renderAssRepoList();
    });
    // Admin tab
    $$('#adminModal [data-atab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('#adminModal [data-atab]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        $$('#adminModal [data-apane]').forEach((p) => p.classList.remove('active'));
        const panel = $('#adminModal [data-apane="' + btn.dataset.atab + '"]');
        if (panel) panel.classList.add('active');
      });
    });

    // Admin anime list: 1 handler click DUY NHẤT (Sửa/Xóa + tick chọn dòng + checkbox + shift).
    // (Bản cũ có 2 handler cùng gắn vào #adminAnimeList: cái cũ cb.click() rồi cái mới
    // toggle tay nữa → click 1 lần mà đảo trạng thái 2 lần = như không chọn.)
    $('#adminAnimeList').addEventListener('click', (e) => {
      // Nút hành động (Sửa / Xóa)
      const btn = e.target.closest('[data-apact]');
      if (btn) {
        const id = btn.dataset.id;
        if (btn.dataset.apact === 'edit') openEditAnimeForm(id);
        else if (btn.dataset.apact === 'del') deleteAnime(id);
        else if (btn.dataset.apact === 'approve') approveAnime(id);
        return;
      }
      const row = e.target.closest('.admin-row');
      if (!row) return;
      const cb = row.querySelector('.admin-cb');
      if (!cb) return;
      const onBox = e.target === cb; // bấm thẳng checkbox: browser đã tự toggle
      const want = onBox ? cb.checked : !cb.checked;
      if (!onBox) cb.checked = want;
      if (e.shiftKey) handleAdminShiftRange('anime', cb, '#adminAnimeList');
      else {
        const cbs = Array.from(document.querySelectorAll('#adminAnimeList .admin-cb'));
        _shiftAnchorIdx.anime = cbs.indexOf(cb);
        setAdminRowChecked('anime', cb, want);
        syncAdminBulkBar('anime');
      }
    });
    // Chọn tất cả + Xóa hàng loạt anime
    const animeSelAll = $('#animeSelectAll');
    if (animeSelAll) {
      animeSelAll.addEventListener('change', () => {
        const all = animeSelAll.checked;
        const cbs = document.querySelectorAll('#adminAnimeList .admin-cb');
        cbs.forEach((cb) => { cb.checked = all; });
        State.adminSelectedAnime.clear();
        if (all) cbs.forEach((cb) => State.adminSelectedAnime.add(String(cb.dataset.cbid)));
        document.querySelectorAll('#adminAnimeList .admin-row').forEach((r) => {
          r.classList.toggle('selected', all);
          r.dataset.explicit = '0';
        });
        syncAdminBulkBar('anime');
      });
    }
    const animeBulkDel = $('#animeBulkDelBtn');
    if (animeBulkDel) animeBulkDel.addEventListener('click', () => bulkDeleteAnime());
    const animeClearSel = $('#animeClearSelBtn');
    if (animeClearSel) animeClearSel.addEventListener('click', () => clearAdminSelection('anime'));

    // Admin song list actions (delegate)
    $('#adminSongList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-spact]');
      if (!btn) return;
      const id = btn.dataset.id;
      if (btn.dataset.spact === 'edit') {
        const s = State.songs.find((x) => String(x.id) === String(id));
        openSongForm(s);
      } else if (btn.dataset.spact === 'del') deleteSong(id);
    });

    // Tick chọn bình luận — 1 handler click DUY NHẤT (Ghim/Xóa + tick + shift).
    $('#adminCommentList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cact]');
      if (btn) {
        adminCommentAction(btn.dataset.cact, btn.dataset.id);
        return;
      }
      const row = e.target.closest('.admin-row');
      if (!row) return;
      const cb = row.querySelector('.admin-cb');
      if (!cb) return;
      const onBox = e.target === cb;
      const want = onBox ? cb.checked : !cb.checked;
      if (!onBox) cb.checked = want;
      if (e.shiftKey) handleAdminShiftRange('comments', cb, '#adminCommentList');
      else {
        const cbs = Array.from(document.querySelectorAll('#adminCommentList .admin-cb'));
        _shiftAnchorIdx.comments = cbs.indexOf(cb);
        setAdminRowChecked('comments', cb, want);
        syncAdminBulkBar('comments');
      }
    });
    // Chọn tất cả + Xóa hàng loạt bình luận
    const commentSelAll = $('#commentSelectAll');
    if (commentSelAll) {
      commentSelAll.addEventListener('change', () => {
        const all = commentSelAll.checked;
        const cbs = document.querySelectorAll('#adminCommentList .admin-cb');
        cbs.forEach((cb) => { cb.checked = all; });
        State.adminSelectedComments.clear();
        if (all) cbs.forEach((cb) => State.adminSelectedComments.add(String(cb.dataset.cbid)));
        document.querySelectorAll('#adminCommentList .admin-row').forEach((r) => r.classList.toggle('selected', all));
        syncAdminBulkBar('comments');
      });
    }
    const commentBulkDel = $('#commentBulkDelBtn');
    if (commentBulkDel) commentBulkDel.addEventListener('click', () => bulkDeleteComments());
    const commentClearSel = $('#commentClearSelBtn');
    if (commentClearSel) commentClearSel.addEventListener('click', () => clearAdminSelection('comments'));

    // ── ASS Cache: upload file ──
    const assCacheFile = $('#assCacheFile');
    if (assCacheFile) {
      assCacheFile.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) addAssFileToCache(file);
        e.target.value = ''; // reset để chọn lại cùng 1 file cũng được
      });
    }
    // ── ASS Cache: autocomplete dropdown cho ô search file ──
    const cacheSearchInput = $('#assCacheSearch');
    const cacheDropdown = $('#assCacheDropdown');
    let acActiveIdx = -1;
    function getCacheAndRepoFiles() {
      const cache = readAssCache();
      const repoFiles = (State.subsFiles || []).map(f => f.name);
      // Chỉ lấy file cache do user tạo (có videoId), bỏ qua file auto-cache từ GitHub
      const userCache = {};
      Object.keys(cache).forEach(k => { if (cache[k] && cache[k].videoId !== undefined) userCache[k] = cache[k]; });
      const all = Object.keys(userCache);
      // merge: user cache first, then repo-only files
      repoFiles.forEach(n => { if (!all.includes(n)) all.push(n); });
      return { all, cache: userCache, repoFiles };
    }
    function renderDropdown(q) {
      if (!cacheDropdown) return;
      const { all, cache } = getCacheAndRepoFiles();
      const ql = (q || '').trim().toLowerCase();
      let items = ql ? all.filter(n => n.toLowerCase().includes(ql)) : all.slice(0, 30);
      acActiveIdx = -1;
      if (!items.length) { cacheDropdown.classList.add('hidden'); return; }
      cacheDropdown.innerHTML = items.map((name, i) => {
        const inCache = !!cache[name];
        let label = esc(name);
        if (ql) {
          const re = new RegExp('(' + ql.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
          label = esc(name).replace(re, '<span class="ac-match">$1</span>');
        }
        const src = inCache ? '<span class="ac-label">💾cache</span>' : '<span class="ac-label">📂repo</span>';
        return '<div class="ac-item" data-ac-name="' + esc(name) + '" title="' + esc(name) + '">' + label + src + '</div>';
      }).join('');
      cacheDropdown.classList.remove('hidden', 'open-up');
      // Lật dropdown lên trên nếu phía dưới không đủ chỗ (cột phụ đề có cuộn riêng trên
      // desktop → dropdown mở xuống sát đáy cột dễ bị cắt mất)
      requestAnimationFrame(() => {
        if (cacheDropdown.classList.contains('hidden')) return;
        const wrap = cacheDropdown.parentElement;
        const scroller = cacheDropdown.closest('.playlist-column');
        if (!wrap || !scroller) return;
        const wr = wrap.getBoundingClientRect();
        const sr = scroller.getBoundingClientRect();
        const need = cacheDropdown.offsetHeight;
        if (sr.bottom - wr.bottom < need && wr.top - sr.top > need) {
          cacheDropdown.classList.add('open-up');
        }
      });
    }
    function selectAcItem(name) {
      if (cacheSearchInput) cacheSearchInput.value = name;
      if (cacheDropdown) cacheDropdown.classList.add('hidden');
    }
    function acNav(dir) {
      if (!cacheDropdown) return;
      const items = $$('.ac-item', cacheDropdown);
      if (!items.length) return;
      items.forEach(el => el.classList.remove('ac-active'));
      acActiveIdx = Math.max(-1, Math.min(items.length - 1, acActiveIdx + dir));
      if (acActiveIdx >= 0) {
        items[acActiveIdx].classList.add('ac-active');
        items[acActiveIdx].scrollIntoView({ block: 'nearest' });
        selectAcItem(items[acActiveIdx].dataset.acName);
      }
    }
    if (cacheSearchInput && cacheDropdown) {
      cacheSearchInput.addEventListener('input', () => {
        renderDropdown(cacheSearchInput.value);
        renderAssCacheList(cacheSearchInput.value);
      });
      cacheSearchInput.addEventListener('focus', () => renderDropdown(cacheSearchInput.value));
      cacheSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); acNav(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); acNav(-1); }
        else if (e.key === 'Enter') { e.preventDefault(); acNav(1); }
        else if (e.key === 'Escape') { cacheDropdown.classList.add('hidden'); }
      });
      cacheDropdown.addEventListener('click', (e) => {
        const item = e.target.closest('.ac-item');
        if (item) selectAcItem(item.dataset.acName);
      });
      // Đóng dropdown khi click ra ngoài
      document.addEventListener('mousedown', (e) => {
        if (!cacheSearchInput.contains(e.target) && !cacheDropdown.contains(e.target)) {
          cacheDropdown.classList.add('hidden');
        }
      });
    }
    // ── ASS Cache: nút ▶ Apply → fetch metadata rồi phát video + load sub ──
    const assCacheApplyBtn = $('#assCacheApply');
    if (assCacheApplyBtn) {
      assCacheApplyBtn.addEventListener('click', async () => {
        const ytInput = $('#assCacheYt');
        const searchInput = $('#assCacheSearch');
        const ytRaw = (ytInput && ytInput.value) ? ytInput.value.trim() : '';
        const searchRaw = (searchInput && searchInput.value) ? searchInput.value.trim() : '';
        const hasPendingAss = !!(State._pendingAssText);
        if (!ytRaw && !searchRaw && !hasPendingAss) { toast('Paste link YouTube hoặc chọn file sub trước!', 'error', 2000); return; }
        const idEl = $('#assCacheId');
        const titleEl = $('#assCacheTitle');

        // ── Nếu có link YouTube → fetch metadata + phát video ──
        if (ytRaw) {
          const yid = parseYoutubeId(ytRaw);
          if (yid) {
            if (idEl) idEl.value = yid;
            // Xóa tiêu đề cũ TRƯỚC KHI fetch để fallback hoạt động đúng
            if (titleEl) titleEl.value = '';
            assCacheApplyBtn.textContent = '⏳';
            // Fetch title qua noembed API
            let gotTitle = false;
            try {
              const r = await fetch('https://noembed.com/embed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + yid));
              const d = await r.json();
              if (d && d.title) {
                if (titleEl) titleEl.value = d.title;
                gotTitle = true;
              }
            } catch (_err) { /* noembed fails → fallback below */ }
            // Phát video YouTube
            loadYtVideo(yid);
            toast('▶ Đang phát video: ' + yid, 'success', 2000);
            // Fallback: nếu noembed không lấy được title → dùng getVideoData() từ YouTube Player
            if (!gotTitle) {
              const tryGetTitle = (retries) => {
                try {
                  const vd = null;
                  if (vd && vd.title && vd.title !== '') {
                    titleEl.value = vd.title;
                  } else if (retries > 0) {
                    setTimeout(() => tryGetTitle(retries - 1), 800);
                  }
                } catch (_e) { if (retries > 0) setTimeout(() => tryGetTitle(retries - 1), 800); }
              };
              setTimeout(() => tryGetTitle(5), 1000);
            }
            assCacheApplyBtn.textContent = '▶';
          }
        }

        // ── Load sub: ưu tiên file vừa upload (pending) → search dropdown → repo ──
        const curId = (idEl && idEl.value) ? idEl.value.trim() : '';
        const curTitle = (titleEl && titleEl.value) ? titleEl.value.trim() : '';

        // Trường hợp 1: có file .ass vừa upload (lưu tạm trong State)
        if (hasPendingAss && State._pendingAssText) {
          const subText = State._pendingAssText;
          const properName = buildAssCacheFileName(curId || 'unknown', curTitle || 'sub');
          // Ghi vào cache
          const pCache = readAssCache();
          pCache[properName] = { name: properName, text: subText, addedAt: Date.now(), videoId: curId, title: curTitle };
          writeAssCache(pCache);
          mergeAssCacheIntoSubs();
          renderAssCacheList();
          // Xoá file pending
          State._pendingAssText = null;
          State._pendingAssFileName = null;
          // Phát video
          const file = { name: properName, cached: true, text: subText, download_url: null };
          const song = buildAssSong(file);
          if (song) {
            await playSong(song);
            renderAssCacheList();
            renderAssStatus();
          } else {
            // Không có YouTube ID hợp lệ → chỉ lưu cache, không phát được
            toast('Đã lưu sub vào cache. Không phát được vì thiếu YouTube ID.', 'warning', 3000);
          }
          return;
        }

        // Trường hợp 2: chọn file từ search dropdown
        const subName = searchRaw;
        if (subName) {
          const cache = readAssCache();
          const { repoFiles } = getCacheAndRepoFiles();

          // Tạo cache entry mới với tên ID_title.ass (nếu có ID/title)
          let targetName = subName;
          if (curId) {
            const properName = buildAssCacheFileName(curId, curTitle || curId);
            if (properName !== subName) {
              // Lưu nội dung sub vào cache với tên mới (ID_title.ass)
              let subText = null;
              if (cache[subName] && cache[subName].text) {
                subText = cache[subName].text;
              } else if (repoFiles.includes(subName)) {
                const repoFile = (State.subsFiles || []).find(f => f.name === subName);
                if (repoFile && repoFile.download_url) {
                  try {
                    assCacheApplyBtn.textContent = '⏳';
                    const sr = await fetch(repoFile.download_url);
                    subText = await sr.text();
                    assCacheApplyBtn.textContent = '▶';
                  } catch (_e) { /* fetch failed, skip */ }
                }
              }
              if (subText) {
                const newCache = readAssCache();
                if (!newCache[properName]) {
                  newCache[properName] = { name: properName, text: subText, addedAt: Date.now(), videoId: curId, title: curTitle };
                  writeAssCache(newCache);
                  mergeAssCacheIntoSubs();
                  renderAssCacheList();
                }
                targetName = properName;
              }
            } else {
              // Cập nhật videoId / title cho cache entry hiện tại
              if (cache[subName] && (!cache[subName].videoId || !cache[subName].title)) {
                cache[subName].videoId = curId;
                cache[subName].title = curTitle;
                writeAssCache(cache);
              }
              targetName = subName;
            }
          }

          const finalCache = readAssCache();
          if (finalCache[targetName]) {
            playCachedAss(targetName);
          } else if (repoFiles.includes(subName)) {
            const repoFile = (State.subsFiles || []).find(f => f.name === subName);
            if (repoFile) playAssSub(repoFile);
          } else {
            toast('Không tìm thấy file "' + subName + '" trong cache/kho.', 'error', 2000);
          }
        }
      });
    }
    // ── ASS Cache: click danh sách (play / download / delete) ──
    const assCacheList = $('#assCacheList');
    if (assCacheList) {
      assCacheList.addEventListener('click', (e) => {
        const row = e.target.closest('.ass-cache-row[data-cache-ass]');
        if (!row) return;
        const name = row.dataset.cacheAss;
        // File có thể đến từ cache máy hoặc từ kho GitHub (kết quả search)
        const isCached = !!readAssCache()[name];
        const actBtn = e.target.closest('[data-cact]');
        if (actBtn) {
          const act = actBtn.dataset.cact;
          if (act === 'play') {
            // Điền ID + Tiêu đề vào ô nhập từ cache entry
            _populateIdTitleFromCache(name);
            if (isCached) playCachedAss(name);
            else {
              const repoFile = (State.subsFiles || []).find((f) => f.name === name);
              if (repoFile) playAssSub(repoFile);
            }
          } else if (act === 'del') deleteAssCache(name);
        } else if (e.target.closest('.cc-dl')) {
          downloadCachedAss(name);
        } else {
          _populateIdTitleFromCache(name);
          if (isCached) playCachedAss(name);
          else {
            const repoFile = (State.subsFiles || []).find((f) => f.name === name);
            if (repoFile) playAssSub(repoFile);
          }
        }
      });
    }

    // ── Admin: tìm kiếm + sắp xếp Anime ──
    const adminAnimeSearch = $('#adminAnimeSearch');
    if (adminAnimeSearch) {
      adminAnimeSearch.addEventListener('input', debounce(() => renderAdminAnimeList(), 180));
    }
    const adminAnimeSort = $('#adminAnimeSort');
    if (adminAnimeSort) {
      adminAnimeSort.addEventListener('change', () => renderAdminAnimeList());
    }
    // ── Admin: tìm kiếm + sắp xếp Comments ──
    const adminCommentSearch = $('#adminCommentSearch');
    if (adminCommentSearch) {
      adminCommentSearch.addEventListener('input', debounce(() => renderAdminCommentList(), 180));
    }
    const adminCommentSort = $('#adminCommentSort');
    if (adminCommentSort) {
      adminCommentSort.addEventListener('change', () => renderAdminCommentList());
    }

    // ── Admin: quản lý repo phụ đề (thêm / xóa) ──
    const addAssRepoBtn = $('#addAssRepoBtn');
    if (addAssRepoBtn) {
      addAssRepoBtn.addEventListener('click', () => {
        const input = $('#assRepoInput');
        if (!input) return;
        const url = input.value.trim();
        if (!url) { toast('Nhập link repo trước.', 'error'); return; }
        if (!/github\.com\/[^/]+\/[^/]+/i.test(url)) {
          toast('Link phải dạng https://github.com/user/repo', 'error', 3200);
          return;
        }
        const repos = readAssRepos();
        // Kiểm tra trùng
        const exists = repos.some((r) => {
          const u = typeof r === 'string' ? r : (r.url || '');
          return u.replace(/\/+$/, '') === url.replace(/\/+$/, '');
        });
        if (exists) { toast('Repo này đã được thêm rồi.', 'error'); return; }
        repos.push(url);
        writeAssRepos(repos);
        input.value = '';
        // Repo mới → ép refresh danh sách để gộp file từ repo vừa thêm
        renderAssRepoList();
        toast('Đã thêm repo ✅ — đang cập nhật danh sách...', 'success');
        fetchSubsFiles(true);
      });
    }
    // Admin: nút ⟳ Cập nhật danh sách — ép fetch lại từ GitHub (bỏ qua cache list)
    const refreshAssRepoBtn = $('#refreshAssRepoBtn');
    if (refreshAssRepoBtn) {
      refreshAssRepoBtn.addEventListener('click', async () => {
        const ok = await inlineConfirm(refreshAssRepoBtn, 'Tải lại danh sách file .ass từ GitHub? Danh sách hiện tại sẽ được thay bằng bản mới nhất.', 'Cập nhật');
        if (!ok) return;
        fetchSubsFiles(true);
      });
    }
    const assRepoList = $('#assRepoList');
    if (assRepoList) {
      assRepoList.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-rp="del"]');
        if (!btn) return;
        const idx = parseInt(btn.dataset.idx, 10);
        if (isNaN(idx)) return;
        if (!confirm('Xóa repo phụ đề này?')) return;
        const repos = readAssRepos();
        repos.splice(idx, 1);
        writeAssRepos(repos);
        renderAssRepoList();
        toast('Đã xóa repo.', 'success');
      });
    }


    // Nút thêm anime, bài hát
    $('#addAnimeBtn').addEventListener('click', openAddAnimeForm);
    // Nút ➕ Thêm anime trên HEADER cho thành viên (admin dùng nút 🛠️ Quản trị)
    const _hAdd = $('#headerAddAnimeBtn');
    if (_hAdd) _hAdd.addEventListener('click', () => {
      if (!State.isLoggedIn) { openModal('loginModal'); return; }
      openAddAnimeForm();
    });
    $('#addSongBtn').addEventListener('click', () => openSongForm(null));

    // Forms
    $('#loginForm').addEventListener('submit', handleLogin);
    $('#animeForm').addEventListener('submit', saveAnime);
    $('#songForm').addEventListener('submit', saveSong);
    // Menu Tài khoản: list của tôi + đổi tên + đổi pass + copy link + công khai
    // + backup/restore + trang chủ mặc định + đăng xuất
    const _ml = $('#accountMyListBtn'); if (_ml) _ml.addEventListener('click', async () => {
      closeModal('accountModal');
      if (!State.myUsername) { toast('Chưa có username — dùng ô "Tên hiển thị" rồi bấm "Đổi tên" để tạo.', 'warning', 4500); return; }
      await showListView(State.myUsername);
    });
    const _rn = $('#accountRenameBtn'); if (_rn) _rn.addEventListener('click', handleAccountRename);
    const _pw = $('#accountPassBtn'); if (_pw) _pw.addEventListener('click', handleAccountPass);
    const _cp = $('#accountCopyLink'); if (_cp) _cp.addEventListener('click', () => {
      const v = $('#accountMyLink').value || '';
      if (!v || v.charAt(0) === '(') { toast('Chưa có link — đổi tên trước để tạo username.', 'warning'); return; }
      copyText(v);
    });
    const _ap = $('#accountPublic'); if (_ap) _ap.addEventListener('change', handleAccountPublic);
    const _lo = $('#accountLogoutBtn'); if (_lo) _lo.addEventListener('click', () => handleLogout());
    const _bb = $('#accountBackupBtn'); if (_bb) _bb.addEventListener('click', backupMyList);
    const _rb = $('#accountRestoreBtn'); if (_rb) _rb.addEventListener('click', () => {
      if (!State.isLoggedIn) { toast('Đăng nhập để restore vào list của bạn.', 'warning'); return; }
      $('#accountRestoreFile').click();
    });
    const _rf = $('#accountRestoreFile'); if (_rf) _rf.addEventListener('change', () => {
      if (_rf.files && _rf.files[0]) restoreMyListFile(_rf.files[0]);
      _rf.value = '';
    });
    // Trang chủ mặc định: mở web (không ?u=) → list admin hay list của mình
    const _hd = $('#accountHome'); if (_hd) _hd.addEventListener('change', () => {
      const v = _hd.value === 'mine' ? 'mine' : 'admin';
      if (v === 'mine' && !State.myUsername) {
        toast('Cần đăng nhập có username mới đặt trang chủ là list của bạn.', 'warning', 4500);
        _hd.value = readHomeDefault();
        return;
      }
      writeHomeDefault(v);
      toast(v === 'mine' ? 'Trang chủ mặc định: List anime của bạn.' : 'Trang chủ mặc định: KullAnime (admin).', 'success');
    });
    // Nút 💾 Lưu nổi (cố định đáy màn hình, ngoài <form>) → submit form anime,
    // vẫn chạy validate required như nút gốc trong .form-actions.
    const animeFabSave = $('#animeFormFabSave');
    if (animeFabSave) animeFabSave.addEventListener('click', () => {
      const form = $('#animeForm');
      if (!form) return;
      if (form.requestSubmit) form.requestSubmit();
      else if (form.reportValidity && !form.reportValidity()) return;
      else form.dispatchEvent(new Event('submit', { cancelable: true }));
    });

    // Seiyuu thêm dòng
    $('#addSeiyuuBtn').addEventListener('click', () => {
      const wrap = $('#afSeiyuuList');
      const row = document.createElement('div');
      row.className = 'seiyuu-editor-row';
      row.innerHTML =
        '<input type="text" class="input" data-seiyuu="name" placeholder="Tên Seiyuu" />' +
        '<input type="text" class="input" data-seiyuu="character" placeholder="Nhân vật" />' +
        '<input type="text" class="input" data-seiyuu="image" placeholder="Ảnh Seiyuu URL" />' +
        '<input type="text" class="input" data-seiyuu="charImage" placeholder="Ảnh nhân vật URL" />' +
        '<button type="button" class="seiyuu-remove" title="Xóa">✕</button>';
      row.querySelector('.seiyuu-remove').addEventListener('click', () => row.remove());
      wrap.appendChild(row);
      row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); // danh sách có thanh cuộn riêng → cuộn tới dòng vừa thêm
    });

    // Liên kết / Link khác: thêm dòng trống vào nhóm tương ứng trong form anime
    const addLinkRow = (wrapId) => {
      const wrap = $(wrapId);
      if (!wrap) return;
      wrap.appendChild(makeLinkEditorRow({}));
      const rows = wrap.querySelectorAll('.seiyuu-editor-row');
      if (rows.length) rows[rows.length - 1].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    $('#addExtLinkBtn').addEventListener('click', () => addLinkRow('#afExtLinksList'));
    $('#addOtherLinkBtn').addEventListener('click', () => addLinkRow('#afOtherLinksList'));

    // AniList tìm kiếm (input id = jikanQuery)
    $('#jikanSearchBtn').addEventListener('click', () => {
      const q = $('#jikanQuery').value.trim();
      if (q) anilistSearch(q);
    });
    $('#jikanQuery').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const q = $('#jikanQuery').value.trim();
        if (q) anilistSearch(q);
      }
    });
    $('#jikanResults').addEventListener('click', (e) => {
      const item = e.target.closest('[data-json]');
      if (!item) return;
      try {
        const it = JSON.parse(decodeEntities(item.dataset.json));
        $('#jikanQuery').value = (it.title && (it.title.english || it.title.romaji)) || '';
        // Cảnh báo sớm nếu anime đã có tên chính y hệt — vẫn cho điền form
        // để xem, nhưng nút Lưu sẽ chặn cứng. Không áp khi đang SỬA record cũ.
        const isEditing = ($('#af_id') && $('#af_id').value) ? $('#af_id').value : null;
        const dupEarly = findAnimeByName(
          [(it.title && (it.title.english || it.title.romaji)) || ''],
          isEditing
        );
        if (dupEarly) {
          toast('⚠️ Anime này có thể đã tồn tại: "' + (dupEarly.title || '') + '".', 'warning', 5000);
        }
        applyAnilistToForm(it);
        hi('jikanResults');
        toast('Đã điền dữ liệu từ ' + ({ jikan: 'Jikan', kitsu: 'Kitsu' }[it._src] || 'AniList') + ' ✅', 'success');
      } catch (err) {
        toast('Lỗi phân tích dữ liệu.', 'error');
      }
    });

    // Poster preview + upload
    $('#af_poster').addEventListener('input', updatePosterPreview);
    $('#af_posterUpload').addEventListener('click', () => $('#af_avatarInput').click());
    $('#af_avatarInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const res = await uploadImageToCloudinary(file);
        $('#af_poster').value = res.secure_url || res.url || '';
        updatePosterPreview();
        toast('Đã tải poster lên ✅', 'success');
      } catch (err) {
        toast('Lỗi tải ảnh: ' + err.message, 'error', 5000);
      }
      e.target.value = '';
    });

    // Export backup
    $('#exportBackupBtn').addEventListener('click', exportBackup);
    // Import backup (khôi phục từ file JSON đã export)
    const importBtn = $('#importBackupBtn');
    const importFile = $('#importBackupFile');
    if (importBtn && importFile) {
      importBtn.addEventListener('click', () => importFile.click());
      importFile.addEventListener('change', () => {
        const f = importFile.files && importFile.files[0];
        if (f) importBackup(f);
        importFile.value = ''; // cho phép chọn lại cùng 1 file ở lần sau
      });
    }

    // Nút "Lấy ảnh nhân vật" / "Cập nhật dữ liệu AniList" / "Lấy liên kết":
    // chỉ reflex khi có anime đã chọn (shift-click / chọn tất cả / không chọn thì disabled)
    const selAnime = State.adminSelectedAnime.size > 0;
    $('#backfillCharsBtn').disabled = !selAnime;
    $('#backfillDataBtn').disabled = !selAnime;
    $('#backfillLinksBtn').disabled = !selAnime;
    $('#backfillCharsBtn').addEventListener('click', () => backfillCharacterImages());
    $('#backfillDataBtn').addEventListener('click', () => backfillAnimeData());
    $('#backfillLinksBtn').addEventListener('click', () => backfillExternalLinks());

    // Nút "✅ Đã xem lần nữa" nằm BÊN TRONG <summary> (khối sổ xuống) — capture sự kiện sớm để bấm nút không làm mở/đóng danh sách ngày
    $('#animeModal').addEventListener('click', (e) => {
      const againBtn = e.target.closest('#btnWatchAgain');
      if (againBtn && againBtn.closest('.detail-watch')) {
        e.preventDefault();
        e.stopPropagation();
        const section = againBtn.closest('.detail-watch');
        const animeId = section && section.dataset.anime;
        if (animeId) recordWatch(animeId);
      }
    }, true);

    // Nút "📋 Cập nhật AniList" trong modal chi tiết anime (chỉ admin)
    $('#animeModal').addEventListener('click', (e) => {
      const qBtn = e.target.closest('#detailQuickUpdateBtn');
      if (qBtn) {
        e.preventDefault();
        e.stopPropagation();
        const animeId = qBtn.dataset.anime;
        if (animeId) quickUpdateAnimeData(animeId);
        return;
      }
    }, true);

    // Comment actions trong modal anime (delegate)
    $('#animeModal').addEventListener('click', (e) => {
      // Bấm tên tác giả → mở list công khai ?u=username (đóng modal chi tiết trước)
      const auBtn = e.target.closest('[data-author-list]');
      if (auBtn) {
        e.preventDefault();
        try { closeModal('animeModal'); } catch (_e) { /* ignore */ }
        openUserListFromName(auBtn.dataset.authorList);
        return;
      }
      // Nút dịch tóm tắt sang tiếng Việt (Google Translate, chỉ hiển thị ở máy người xem)
      const trBtn = e.target.closest('#synopsisTranslateBtn');
      if (trBtn && trBtn.dataset.anime) {
        toggleSynopsisTranslation(trBtn.dataset.anime);
        return;
      }
      // Nút "💬 Trả lời" (reply threading): bật trạng thái trả lời + cuộn tới comment đang reply
      const rbtn = e.target.closest('[data-reply-to]');
      if (rbtn) {
        e.preventDefault();
        setReplyTo(rbtn.dataset.replyTo, rbtn.dataset.replyAuthor);
        /* Cuộn tới composer inline (nằm cuối comment đang reply) để chắc chắn thấy ô nhập */
        const composer = $('#composer');
        if (composer && composer.scrollIntoView) composer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      // Nhãn "↳ Trả lời @tên" trong reply con: nhảy tới bình luận cha
      const gj = e.target.closest('[data-reply-go]');
      if (gj) {
        e.preventDefault();
        const parentEl = document.querySelector('.comment-item[data-id="' + gj.dataset.replyGo + '"]');
        if (parentEl && parentEl.scrollIntoView) parentEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      // Nút trả lời bằng trích dẫn (ai cũng dùng được, kể cả chưa đăng nhập)
      const q = e.target.closest('[data-quote-src]');
      if (q) {
        e.preventDefault();
        quoteIntoComment(q.dataset.quoteAuthor, q.dataset.quoteSrc);
        return;
      }
      // Nút xem thêm / thu gọn bình luận dài
      const tg = e.target.closest('.long-text-toggle');
      if (tg) { toggleLongText(tg); return; }
      const btn = e.target.closest('[data-act]');
      if (btn) handleCommentAction(btn.dataset.act, btn.dataset.id);
      // Thể loại: nút ">" mở/đóng toàn bộ
      const gmore = e.target.closest('[data-genre-more]');
      if (gmore) {
        const wrap = gmore.closest('.genre-chips');
        if (wrap) {
          const open = wrap.classList.toggle('open');
          const caret = wrap.querySelector('[data-more-caret]');
          const label = wrap.querySelector('[data-more-label]');
          if (caret) caret.textContent = open ? '▴' : '▾';
          if (label) {
            label.textContent = open ? 'Thu gọn' : (wrap.querySelectorAll('.chip-btn').length - 5) + ' thể loại';
          }
        }
        return;
      }
      // Tag: nút "+N" xổ toàn bộ tag ngay tại chỗ (giống thể loại), nút thành "−" để thu gọn
      const tmore = e.target.closest('[data-tag-more]');
      if (tmore) {
        const wrap = tmore.closest('.tag-chips');
        if (wrap) {
          const open = wrap.classList.toggle('open');
          const label = wrap.querySelector('[data-tag-more-label]');
          const rest = Math.max(0, wrap.querySelectorAll('.chip-tag').length - 3);
          if (label) label.textContent = open ? '−' : '+' + rest;
        }
        return;
      }
      // Icon trạng thái xem của tôi — bấm là lưu liền (⏳ lưu "Đang xem" + mở popup chọn tập)
      const watchIco = e.target.closest('.watch-ico');
      if (watchIco && watchIco.dataset.status) {
        const tracker = $('#myTracker');
        if (tracker && tracker.dataset.anime) {
          if (watchIco.dataset.status === 'Đang xem') {
            e.__popOpened = true;
            openEpisodePop(watchIco, tracker.dataset.anime);
            saveMyTracker(tracker.dataset.anime, { my_status: 'Đang xem' });
          } else {
            syncWatchOnStatus(tracker.dataset.anime, watchIco.dataset.status);
          }
        }
        return;
      }
      // Nút ♥ trong tracker mở popup chấm điểm
      const rateBtn = e.target.closest('#myRatingBtn');
      if (rateBtn) {
        const tracker = $('#myTracker');
        if (tracker && tracker.dataset.anime) {
          e.__popOpened = true;
          openHeartPop(rateBtn, tracker.dataset.anime);
        }
        return;
      }
      // Nút ✏️ Sửa anime (cùng dãy nút admin) — mở form sửa, không đóng modal chi tiết
      const detailEdit = e.target.closest('#detailEditBtn');
      if (detailEdit) {
        if (!State.isAdmin) return;
        const animeId = detailEdit.dataset.anime
          || (($('#myTracker') || {}).dataset || {}).anime;
        if (!animeId) return;
        e.__popOpened = true;
        openEditAnimeForm(animeId);
        return;
      }
      // Nút ✕ xoá một ngày đã xem khỏi danh sách
      const delBtn = e.target.closest('.watch-date-del');
      if (delBtn && delBtn.dataset.watchDel) {
        const section = delBtn.closest('.detail-watch');
        const animeId = section && section.dataset.anime;
        if (animeId) removeWatchDate(animeId, delBtn.dataset.watchDel);
        return;
      }
      // Nút ✏️ sửa ngày — đổi ô ngày thành input date để chỉnh
      const editBtn = e.target.closest('.watch-date-edit');
      if (editBtn && editBtn.dataset.watchEdit) {
        const row = editBtn.closest('.watch-date-row');
        const section = editBtn.closest('.detail-watch');
        const animeId = section && section.dataset.anime;
        if (row && animeId) {
          const txt = row.querySelector('[data-date-txt]');
          if (txt) txt.innerHTML = '<input type="date" class="watch-date-input" value="' + editBtn.dataset.watchEdit + '" />';
          const actions = row.querySelector('.watch-date-actions');
          if (actions) {
            actions.innerHTML = '<button type="button" class="watch-date-save" data-watch-save="' + editBtn.dataset.watchEdit + '" title="Lưu ngày">✔</button>';
          }
        }
        return;
      }
      // Nút ✔ lưu ngày đã sửa
      const saveBtn = e.target.closest('.watch-date-save');
      if (saveBtn && saveBtn.dataset.watchSave) {
        const row = saveBtn.closest('.watch-date-row');
        const section = saveBtn.closest('.detail-watch');
        const animeId = section && section.dataset.anime;
        const input = row && row.querySelector('.watch-date-input');
        if (animeId && input && input.value) editWatchDate(animeId, saveBtn.dataset.watchSave, input.value);
        return;
      }
    });

    // Popup mini (chọn tập / chấm ♥): xử lý chọn + đóng khi bấm bên ngoài
    document.addEventListener('click', (e) => {
      // Menu trạng thái (🌸 trên card): chọn 1 — "Đang xem" mở tiếp popup chọn tập
      const st = e.target.closest('#statusPop .status-opt');
      if (st) {
        const pop = $('#statusPop');
        const id = pop && pop.dataset.anime;
        if (id) {
          const lbl = String(st.dataset.status || '');
          if (lbl === 'Đang xem') {
            e.__popOpened = true;
            const r = st.getBoundingClientRect();
            closeMiniPop();
            openEpisodePop(st, id);
            const epP = $('#epPop');
            if (epP && r) {
              const pw = epP.offsetWidth;
              const ph = epP.offsetHeight;
              let left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
              let top = r.bottom + 6;
              if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
              epP.style.left = left + 'px';
              epP.style.top = top + 'px';
            }
            const a = findGridAnime(id);
            if (a && myStatusMeta(myViewOf(a).my_status).cls !== 'my-watching') saveMyTracker(id, { my_status: 'Đang xem' });
          } else {
            closeMiniPop();
            syncWatchOnStatus(id, lbl).then((ok) => {
              if (ok) toast('Đã đặt trạng thái: ' + lbl, 'success');
            });
          }
        }
        return;
      }
      const ep = e.target.closest('#epPop .ep-opt');
      if (ep) {
        const pop = $('#epPop');
        if (pop && pop.dataset.anime) pickEpisode(pop.dataset.anime, ep.dataset.ep);
        return;
      }
      const ht = e.target.closest('#heartPop .heart-opt');
      if (ht) {
        const pop = $('#heartPop');
        if (pop && pop.dataset.anime) pickHeart(pop.dataset.anime, ht.dataset.val);
        return;
      }
      if (!e.target.closest('#heartPop, #epPop, #statusPop') && !e.__popOpened) closeMiniPop();
    });

    // Accordion: modal chi tiết anime chỉ mở 1 mục cùng lúc (Seiyuu / Liên kết / Số lần đã xem) —
    // sự kiện 'toggle' không nổi bọt nên phải bắt ở giai đoạn capture trên modal
    const animModalEl = $('#animeModal');
    if (animModalEl) {
      animModalEl.addEventListener('toggle', (e) => {
        const d = e.target;
        if (d.tagName !== 'DETAILS' || !d.open || !d.classList.contains('detail-collapse')) return;
        animModalEl.querySelectorAll('details.detail-collapse[open]').forEach((x) => { if (x !== d) x.open = false; });
      }, true);
    }
  }

  /* ──────────────────────────────────────────────────────
     20. SWITCH TAB (Anime / Music / Chat All)
     ────────────────────────────────────────────────────── */
  // Tải chat 1 lần khi mở web — không tự làm mới định kỳ (chỉ làm mới khi tải lại trang)
  function refreshChat() {
    loadGlobalChat();
  }

  // Upload ảnh trong chat chung
  async function handleChatImageUpload() {
    const input = $('#chatUploadImgInput');
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const result = await uploadImageToCloudinary(file);
      const url = result.secure_url || result.url;
      if (!url) throw new Error('Không lấy được URL ảnh.');
      const box = $('#chatBox');
      const imgMd = '![' + esc(file.name || 'ảnh') + '](' + esc(url) + ')';
      box.value = (box.value || '') + (box.value ? '\n' : '') + imgMd;
      toast('Đã tải ảnh lên ✅', 'success');
    } catch (err) {
      toast('Lỗi tải ảnh: ' + err.message, 'error', 5000);
    }
    input.value = '';
  }

  function switchTab(tabName) {
    if (tabName !== 'anime' && tabName !== 'music') return;
    $$('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.dataset.panel === tabName);
    });
    $$('.nav-tab[data-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });
    // Nút SUB bong bóng cài đặt phụ đề: chỉ hiện khi ở tab Song (music)
    document.body.classList.toggle('is-song', tabName === 'music');
    // Đóng popup cài đặt phụ đề nếu đang mở khi rời tab Song
    if (tabName !== 'music') {
      const sp = _subPopupEl;
      if (sp && isSubPanelOpen()) {
        hideSubPanel();
      }
      // Thoát fullscreen video nếu đang bật
      if (document.fullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    }
    // Đổi brand theo tab: KullAnime/KullSong (hoặc {user}Anime khi đang xem list)
    updateBrand(tabName);
    // Di chuyển liquid-glass indicator theo tab đang mở
    const nav = $('.main-nav');
    const activeBtn = nav && nav.querySelector('.nav-tab[data-tab="' + tabName + '"]');
    moveTabIndicator(nav, activeBtn);
    // Quay lại tab Anime: đo lại số cột lưới (layout có thể đã đổi khi đang ở tab khác)
    if (tabName === 'anime' && (State.animes || []).length > 0) renderAnimeGrid();
    // Lưu tab đang mở vào localStorage
    try { localStorage.setItem('kullanime_lastTab', tabName); } catch (_e) {}
  }

  function closeAllModals() {
    $$('.modal-overlay.open').forEach((m) => {
      m.classList.remove('open');
      m.setAttribute('aria-hidden', 'true');
    });
  }

  function decodeEntities(str) {
    const txt = document.createElement('textarea');
    txt.innerHTML = String(str || '');
    return txt.value;
  }

  /* ──────────────────────────────────────────────────────
     21. KHỞI TẠO APP
     ────────────────────────────────────────────────────── */
  async function init() {
    // Dựng nền sao NGAY LẬP TỨC — không chờ Supabase/mạng: nếu initSupabase() chậm
    // hoặc treo (fetch không phản hồi) thì sao vẫn hiện bình thường.
    loadBgFx();
    await initSupabase();
    ensureSubSettings(); // nạp cài đặt phụ đề toàn cục từ localStorage
    loadPlayerPrefs();   // nạp tùy chọn tự động / ngẫu nhiên từ localStorage
    bindEvents();
    updatePlayerControlsUI();
    // Load cache danh sách .ass ngay lập tức (không cần chờ load anime/songs)
    fetchSubsFiles();
    // Khôi phục tab đang active từ cache (mặc định anime)
    let lastTab = 'anime';
    try { lastTab = localStorage.getItem('kullanime_lastTab') || 'anime'; } catch (_e) {}
    switchTab(lastTab);
    // Cache-first: render ngay từ cache nếu còn fresh (0 request Supabase)
    const _pubCache = readPubDataCache();
    if (_pubCache && isPubCacheFresh(_pubCache)) {
      if (_pubCache.animes.length) { State.animes = _pubCache.animes; renderAnimeGrid(); }
      if (_pubCache.songs.length)  { State.songs  = _pubCache.songs;  renderSongList(); }
    }
    // Auto-check 60s/lần: render cache trước (0 request) → F5 dồn trong 60s thì
    // DÙNG CACHE, không đụng mạng; quá 60s (hoặc máy mới/mất cache) mới hỏi
    // server đúng 1 câu "có gì mới?" (RPC ~0.5KB).
    // - Không có gì mới → 0 byte dữ liệu (trường hợp phổ biến nhất), KHÔNG toast.
    // - Có mới → chỉ tải record đổi sau mốc cache (vài KB) + toast ✨/🎵.
    // - Lần đầu/mất cache/RPC lỗi/phát hiện xóa → fetch full 1 lần như cũ (không trắng trang).
    // Mốc lần check lưu localStorage (kullanime_refresh_at) nên F5 không reset được.
    // Gói auto-sync trong1 promise → chạy SONG SONG với refreshAuthState bên dưới:
    // loadMyListData chỉ nạp State.myStates (myViewOf merge lúc render, KHÔNG ghi
    // State.animes) nên 2 nhánh không tranh chấp → wall time ≈ max(sync, auth+mylist)
    // thay vì tổng cả3 như trước.
    const syncDone = (async () => {
      if (shouldAutoSync(!!(_pubCache && (_pubCache.animes.length || _pubCache.songs.length)))) {
        stampRefreshAtSilent();
        try {
          const rAnime = await syncTableIncrementalSafe('animes');
          if (rAnime === 'full' || rAnime === 'error') await loadAnimes();
          const rSong = await syncTableIncrementalSafe('songs');
          if (rSong === 'full' || rSong === 'error') await loadSongs();
        } catch (_e) {
          await Promise.all([loadAnimes(), loadSongs()]);
        }
      }
    })();
    updateLoginUI();
    await refreshAuthState(); // PHẢI await trước loadMyListData (syncDone vẫn chạy ngầm)
    // Đợi song song: dữ liệu public (sync) + profile/states riêng của mình
    await Promise.all([syncDone, loadMyListData()]);
    // Chế độ list khi mở trang: ?u=username (link share) > cài đặt trang chủ
    // mặc định (mine) > list admin. Link share = URL có ?u= trên thanh địa chỉ.
    State.viewingUser = readViewUserParam();
    // Vẽ lại CHỈ khi thật sự cần và LUÔN quiet (no-anim):
    // - Chưa login + lưới đã có dữ liệu → chẳng có gì mới → BỎ QUA (trước đây
    //   luôn render không quiet → cả lưới "chớp" ~vài giây sau khi vào web).
    // - Lưới còn trống → vẽ để hiện thông báo "Chưa có anime" (không có card → không chớp).
    // - Đang mở ?u= → showListView bên dưới tự vẽ (quiet).
    // - Đã login → vẽ lại quiet để hiện điểm/trạng thái riêng vừa nạp.
    if ((State.isLoggedIn || !(State.animes || []).length) && !State.viewingUser) renderAnimeGrid(true);
    if (State.viewingUser) {
      await showListView(State.viewingUser);
    } else if (readHomeDefault() === 'mine' && State.myUsername) {
      await showListView(State.myUsername);
    }
    // Khởi động chat chung (sticky bar) + captcha chat
    newChatCaptcha();
    refreshChat();
    // Realtime: lắng nghe tin chat mới theo thời gian thực (Postgres Changes)
    setupChatRealtime();
    // Dữ liệu công khai chỉ tải 1 lần khi mở web — không tự làm mới định kỳ
    // (tránh "chớp" lại giao diện khi trang mở lâu). Làm mới khi tải lại trang.
  }

  // Bắt đầu khi DOM sẵn sàng
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();


