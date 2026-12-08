import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

(function () {
  'use strict';

  var app = window.imgsfix || {};
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function isArabicLang() {
    if (app && app.lang === 'ar') return true;
    var root = document.documentElement;
    return !!(root && (root.lang === 'ar' || root.dir === 'rtl'));
  }

  var LOCAL_I18N = {
    en: {
      ve_tab_select: 'Select',
      ve_title_select: 'Select / Transform',
      ve_drawer_text: 'Text & Fonts',
      ve_drawer_image: 'Images & Logos',
      ve_drawer_stickers: 'Stickers & Shapes',
      ve_drawer_filters: 'Filters & VFX',
      ve_drawer_audio: 'Audio & Music',
      ve_drawer_clip: 'Clip & Speed',
      ve_start_no_media: 'Blank timeline',
      ve_files_picked_one: '1 file ready',
      ve_files_picked_many: 'files ready',
      ve_recent_empty: 'No recent projects saved yet.',
      ve_recent_open: 'Open',
      ve_recent_del: 'Delete',
      ve_recent_opened: 'Recent studio session restored!',
      ve_recent_default_name: 'Studio Reel',
      ve_recent_clips: 'clips',
      ve_relink_short: 'OFFLINE · RELINK',
      ve_relink_canvas: 'OFFLINE · RELINK MEDIA',
      ve_safezone_canvas: 'SAFE ZONE · REELS / TIKTOK',
      ve_lane_fx: 'FX · Timed Visual Effects',
      ve_lane_t3: 'T3 · Music / Voiceover',
      've.rail.select': 'Select',
      've.rail.text': 'Text',
      've.rail.images': 'Images',
      've.rail.stickers': 'Stickers',
      've.rail.filters': 'Filters',
      've.rail.audio': 'Audio',
      've.rail.clip': 'Clip',
      've.top.newProject': 'New Project',
      've.top.openProject': 'Open .vproj',
      've.top.saveProject': 'Save .vproj',
      've.top.exportMp4': 'Export MP4',
      've.modal.title': 'Start Your New Project',
      've.modal.subtitle': 'Create and edit short videos & Reels up to 5 minutes. Choose a video size, continue a recent project, or open media from your device.',
      've.modal.newCardTitle': 'New Project',
      've.modal.startBtn': 'Start Editing',
      've.modal.recentTitle': 'Recent Projects',
      've.modal.demoBtn': 'Load Demo Reel',
      've.modal.openCardTitle': 'Open Project or Media from Device',
      've.modal.browseBtn': 'Browse Files',
      've.ctx.center': 'Center',
      've.ctx.duplicate': 'Duplicate',
      've.ctx.resetScale': 'Reset Size',
      've.ctx.delete': 'Delete',
      've.hint.maxDuration': 'Designed for short-form videos & Reels (up to 5 minutes) for fast, smooth editing.',
      've.err.durationExceeded': 'This video is longer than 5 minutes. Please choose a clip that is 5 minutes or shorter.',
      've.drop.imageOrSvg': 'Drop a PNG, JPG, WebP image or SVG logo here',
      've.top.importMedia': 'Add Media',
      've.err.totalDurationExceeded': 'Total project duration cannot exceed 5 minutes.',
      ve_btn_mute_clip: 'Mute Clip',
      ve_btn_unmute_clip: 'Unmute Clip',
      ve_audio_sep_ok: 'Video added to T1 & audio separated to T3!',
      ve_btn_import_srt: '+ Import .SRT',
      ve_srt_loaded: 'Subtitles added to Track 2!',
      ve_err_srt: 'No valid subtitle entries found in this .SRT file.',
      ve_err_srt_size: 'Subtitle file is too large (max 2 MB).',
      ve_lbl_anim_in: 'In Animation',
      ve_lbl_anim_out: 'Out Animation',
      ve_lbl_scale: 'Scale',
      ve_lbl_rotation: 'Rotation',
      ve_sfx_title: 'Quick SFX (Insert at Playhead)',
      ve_sfx_added: 'Sound effect added at playhead!',
      ve_sfx_whoosh: 'Whoosh',
      ve_sfx_pop: 'Pop',
      ve_sfx_ding: 'Ding',
      ve_sfx_swoosh: 'Swoosh',
      ve_sfx_click: 'Click',
      ve_sfx_bass: 'Bass Drop',
      ve_aria_playback_qual: 'Playback Resolution',
      ve_btn_safezone_tiktok: 'Safe: TikTok',
      ve_btn_safezone_reels: 'Safe: Reels',
      ve_btn_safezone_shorts: 'Safe: Shorts',
      ve_safezone_tiktok: 'SAFE ZONE · TIKTOK',
      ve_safezone_reels: 'SAFE ZONE · REELS',
      ve_safezone_shorts: 'SAFE ZONE · SHORTS',
      ve_qual_auto: 'Auto',
      ve_qual_export_note: 'Preview only · MP4 export renders full 720p/1080p',
      ve_qual_switched: 'Preview quality',
      ve_proxy_building: 'Building fast preview proxy...',
      ve_btn_fullscreen: 'Fullscreen / Theater Preview (F)',
      ve_btn_exit_fullscreen: 'Exit Fullscreen (Esc / F)',
      ve_shortcuts_legend: 'Space Play/Pause · C Scissors · S / Ctrl+B Split · Q Quality · F Fullscreen · Left/Right -1/+1 Frame · Shift+Arrows -1s/+1s · Del Delete · Ctrl+D Duplicate · Ctrl+Z/Y Undo/Redo · M Mute · Esc Deselect/Close · Ctrl+S Save .vproj'
    },
    ar: {
      ve_tab_select: 'تحديد',
      ve_title_select: 'تحديد وتحريك العناصر',
      ve_drawer_text: 'النصوص والخطوط',
      ve_drawer_image: 'الصور والشعارات',
      ve_drawer_stickers: 'الملصقات والأشكال',
      ve_drawer_filters: 'الفلاتر والمؤثرات',
      ve_drawer_audio: 'الصوت والموسيقى',
      ve_drawer_clip: 'تعديل المقطع والسرعة',
      ve_start_no_media: 'جدول زمني فارغ',
      ve_files_picked_one: 'ملف واحد جاهز',
      ve_files_picked_many: 'ملفات جاهزة',
      ve_recent_empty: 'لا توجد مشاريع محفوظة مؤخراً بعد.',
      ve_recent_open: 'فتح',
      ve_recent_del: 'حذف',
      ve_recent_opened: 'تمت استعادة الجلسة الأخيرة بنجاح!',
      ve_recent_default_name: 'مشروع ريلز',
      ve_recent_clips: 'مقاطع',
      ve_relink_short: 'مفقود · أعد الربط',
      ve_relink_canvas: 'ملف مفقود · أعد ربط الوسائط',
      ve_safezone_canvas: 'منطقة الأمان · ريلز وتيك توك',
      ve_lane_fx: 'FX · مسار المؤثرات البصرية',
      ve_lane_t3: 'T3 · مسار الموسيقى والتعليق الصوتي',
      've.rail.select': 'تحديد',
      've.rail.text': 'النصوص',
      've.rail.images': 'الصور',
      've.rail.stickers': 'ملصقات',
      've.rail.filters': 'فلاتر',
      've.rail.audio': 'الصوت',
      've.rail.clip': 'المقطع',
      've.top.newProject': 'مشروع جديد',
      've.top.openProject': 'فتح .vproj',
      've.top.saveProject': 'حفظ .vproj',
      've.top.exportMp4': 'تصدير MP4',
      've.modal.title': 'ابدأ مشروعك الجديد',
      've.modal.subtitle': 'أنشئ وحرر الفيديوهات القصيرة والريلز حتى 5 دقائق. اختر مقاس الفيديو، أكمل مشروعاً سابقاً، أو افتح وسائط من جهازك.',
      've.modal.newCardTitle': 'مشروع جديد',
      've.modal.startBtn': 'بدء المونتاج',
      've.modal.recentTitle': 'المشاريع الأخيرة',
      've.modal.demoBtn': 'تحميل المشروع التجريبي',
      've.modal.openCardTitle': 'فتح مشروع أو وسائط من الجهاز',
      've.modal.browseBtn': 'تصفح الملفات',
      've.ctx.center': 'توسيط',
      've.ctx.duplicate': 'تكرار',
      've.ctx.resetScale': 'الحجم الأصلي',
      've.ctx.delete': 'حذف',
      've.hint.maxDuration': 'مُصمّم للفيديوهات القصيرة والريلز (بحد أقصى 5 دقائق) لتجربة مونتاج سريعة وسلسة.',
      've.err.durationExceeded': 'مدة هذا الفيديو تتجاوز 5 دقائق. يرجى اختيار مقطع مدته 5 دقائق أو أقل.',
      've.drop.imageOrSvg': 'أفلت صورة PNG أو JPG أو WebP أو شعار SVG هنا',
      've.top.importMedia': 'إضافة وسائط',
      've.err.totalDurationExceeded': 'لا يمكن أن تتجاوز المدة الإجمالية للمشروع 5 دقائق.',
      ve_btn_mute_clip: 'كتم المقطع',
      ve_btn_unmute_clip: 'إلغاء كتم المقطع',
      ve_audio_sep_ok: 'تمت إضافة الفيديو في المسار ١ وفصل الصوت تلقائياً إلى المسار ٣!',
      ve_btn_import_srt: '+ استيراد ترجمة .SRT',
      ve_srt_loaded: 'تمت إضافة الترجمات إلى المسار ٢!',
      ve_err_srt: 'لم يتم العثور على نصوص ترجمة صالحة في ملف .SRT.',
      ve_err_srt_size: 'حجم ملف الترجمة كبير جداً (الحد الأقصى ٢ ميجابايت).',
      ve_lbl_anim_in: 'حركة الدخول',
      ve_lbl_anim_out: 'حركة الخروج',
      ve_lbl_scale: 'الحجم (Scale)',
      ve_lbl_rotation: 'الدوران',
      ve_sfx_title: 'مؤثرات صوتية سريعة (تُضاف عند المؤشر)',
      ve_sfx_added: 'تمت إضافة المؤثر الصوتي عند موضع المؤشر!',
      ve_sfx_whoosh: 'اندفاع (Whoosh)',
      ve_sfx_pop: 'فقاعة (Pop)',
      ve_sfx_ding: 'رنين (Ding)',
      ve_sfx_swoosh: 'تمرير (Swoosh)',
      ve_sfx_click: 'نقرة (Click)',
      ve_sfx_bass: 'هبوط باس (Bass)',
      ve_aria_playback_qual: 'دقة المعاينة',
      ve_btn_safezone_tiktok: 'أمان: تيك توك',
      ve_btn_safezone_reels: 'أمان: ريلز',
      ve_btn_safezone_shorts: 'أمان: شورتس',
      ve_safezone_tiktok: 'منطقة الأمان · تيك توك',
      ve_safezone_reels: 'منطقة الأمان · ريلز',
      ve_safezone_shorts: 'منطقة الأمان · شورتس',
      ve_qual_auto: 'تلقائي',
      ve_qual_export_note: 'للمعاينة فقط · التصدير يحفظ بدقة 720p/1080p كاملة',
      ve_qual_switched: 'جودة المعاينة',
      ve_proxy_building: 'جاري تجهيز نسخة معاينة سريعة...',
      ve_btn_fullscreen: 'ملء الشاشة / تكبير المسرح (F)',
      ve_btn_exit_fullscreen: 'إنهاء ملء الشاشة (Esc / F)',
      ve_shortcuts_legend: 'Space تشغيل/إيقاف · C مقص · S / Ctrl+B تقسيم · Q الجودة · F ملء الشاشة · الأسهم إطار واحد · Shift+الأسهم ثانية واحدة · Del حذف · Ctrl+D تكرار · Ctrl+Z/Y تراجع/إعادة · M كتم · Esc إلغاء التحديد · Ctrl+S حفظ .vproj'
    }
  };

  function tr(key, fallback) {
    if (app && typeof app.t === 'function') {
      var v = app.t(key);
      if (v && v !== key) return v;
    }
    var dict = LOCAL_I18N[isArabicLang() ? 'ar' : 'en'];
    if (dict && dict[key]) return dict[key];
    return fallback !== undefined ? fallback : key;
  }

  function showToast(msg, kind) {
    if (app && typeof app.toast === 'function') app.toast(msg, kind);
  }

  function sanitizeFilename(name) {
    var base = String(name || 'reels_studio_imgsfix').replace(/[\/\\:*?"<>|\x00-\x1F]+/g, '_').replace(/^\.+|\.+$/g, '').trim();
    return base || 'reels_studio_imgsfix';
  }

  function triggerDownload(blob, filename) {
    var safe = sanitizeFilename(filename);
    if (app && typeof app.triggerDownload === 'function') {
      return app.triggerDownload(blob, safe);
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = safe;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      try { URL.revokeObjectURL(url); } catch (_e) {}
    }, 3000);
    return true;
  }

  /* ============================================================================
     CONSTANTS, LIMITS & STUDIO CATALOGS
     ============================================================================ */
  var MAX_TIMELINE_SEC = 300;
  var MAX_SOURCE_DURATION_SEC = 300;
  var MIN_CLIP_DUR = 0.25;
  var MIN_OVERLAY_DUR = 0.4;
  var MAX_UNDO = 25;
  var MAX_VIDEO_BYTES = 500 * 1024 * 1024;
  var MAX_AUDIO_EXTRACT_BYTES = 350 * 1024 * 1024;
  var MAX_IMAGE_BYTES = 40 * 1024 * 1024;
  var MAX_AUDIO_BYTES = 200 * 1024 * 1024;
  var MAX_VPROJ_BYTES = 45 * 1024 * 1024;
  var MAX_IMAGE_DIM = 2048;
  var MAX_EMBED_IMG_DIM = 1280;

  var ASPECT_SPECS = {
    '9:16': { w1080: 1080, h1080: 1920, w720: 720, h720: 1280, label: '9:16' },
    '16:9': { w1080: 1920, h1080: 1080, w720: 1280, h720: 720, label: '16:9' },
    '1:1':  { w1080: 1080, h1080: 1080, w720: 720, h720: 720,  label: '1:1'  },
    '4:5':  { w1080: 1080, h1080: 1350, w720: 720, h720: 900,  label: '4:5'  }
  };

  var FONTS = [
    { name: 'Cairo', label: 'Cairo (عربي / EN)', lang: 'ar' },
    { name: 'Tajawal', label: 'Tajawal (عربي حديث)', lang: 'ar' },
    { name: 'Changa', label: 'Changa (عربي عريض)', lang: 'ar' },
    { name: 'Almarai', label: 'Almarai (عربي نظيف)', lang: 'ar' },
    { name: 'IBM Plex Sans Arabic', label: 'IBM Plex Arabic (احترافي)', lang: 'ar' },
    { name: 'Readex Pro', label: 'Readex Pro (عربي هندسي)', lang: 'ar' },
    { name: 'Reem Kufi', label: 'Reem Kufi (كوفي عصري)', lang: 'ar' },
    { name: 'Amiri', label: 'Amiri (نسخ كلاسيكي)', lang: 'ar' },
    { name: 'Aref Ruqaa', label: 'Aref Ruqaa (خط الرقعة)', lang: 'ar' },
    { name: 'Lalezar', label: 'Lalezar (عناوين قوية)', lang: 'ar' },
    { name: 'El Messiri', label: 'El Messiri (أنيق)', lang: 'ar' },
    { name: 'Lemonada', label: 'Lemonada (مرح)', lang: 'ar' },
    { name: 'Impact', label: 'Impact (Viral Bold)', lang: 'en' },
    { name: 'Anton', label: 'Anton (YouTube Punch)', lang: 'en' },
    { name: 'Bebas Neue', label: 'Bebas Neue (Tall Condensed)', lang: 'en' },
    { name: 'Montserrat', label: 'Montserrat (Modern Black)', lang: 'en' },
    { name: 'Oswald', label: 'Oswald (Clean Narrow)', lang: 'en' },
    { name: 'Poppins', label: 'Poppins (Geometric)', lang: 'en' },
    { name: 'Roboto', label: 'Roboto (Clean Sans)', lang: 'en' },
    { name: 'Luckiest Guy', label: 'Luckiest Guy (Cartoon Pop)', lang: 'en' },
    { name: 'Bangers', label: 'Bangers (Comic Action)', lang: 'en' },
    { name: 'Playfair Display', label: 'Playfair Display (Luxury Serif)', lang: 'en' },
    { name: 'Pacifico', label: 'Pacifico (Script Brush)', lang: 'en' },
    { name: 'Permanent Marker', label: 'Permanent Marker (Marker)', lang: 'en' }
  ];

  var TEXT_STYLES = [
    { id: 'hook', key: 've_st_hook', defEn: 'Bold Hook', defAr: 'عنوان بارز', fill1: '#ffffff', fill2: '#fde047', grad: true, stroke: '#0f172a', strokeW: 10, bgMode: 'none', bg: '#2563eb', shadow: true },
    { id: 'breaking', key: 've_st_breaking', defEn: 'Breaking News', defAr: 'عاجل / شريط', fill1: '#ffffff', fill2: '#ffffff', grad: false, stroke: '#7f1d1d', strokeW: 0, bgMode: 'slant', bg: '#dc2626', shadow: true },
    { id: 'pill', key: 've_st_pill', defEn: 'Caption Pill', defAr: 'كبسولة ناعمة', fill1: '#ffffff', fill2: '#ffffff', grad: false, stroke: '#000000', strokeW: 0, bgMode: 'pill', bg: '#2563eb', shadow: false },
    { id: 'neon', key: 've_st_neon', defEn: 'Neon Glow', defAr: 'توهج نيون', fill1: '#67e8f9', fill2: '#f472b6', grad: true, stroke: '#0f172a', strokeW: 4, bgMode: 'none', bg: '#0f172a', shadow: false, glow: '#38bdf8' },
    { id: 'comic', key: 've_st_comic', defEn: '3D Comic', defAr: 'كوميك ثلاثي', fill1: '#fde047', fill2: '#f97316', grad: true, stroke: '#111827', strokeW: 12, bgMode: 'none', bg: '#111827', shadow3d: true },
    { id: 'luxury', key: 've_st_luxury', defEn: 'Golden Lux', defAr: 'ذهبي فاخر', fill1: '#fef08a', fill2: '#d97706', grad: true, stroke: '#451a03', strokeW: 5, bgMode: 'none', bg: '#1c1917', shadow: true },
    { id: 'subtitle', key: 've_st_sub', defEn: 'Clean Sub', defAr: 'ترجمة نظيفة', fill1: '#ffffff', fill2: '#ffffff', grad: false, stroke: '#000000', strokeW: 4, bgMode: 'soft', bg: '#0f172a', shadow: true }
  ];

  var VFX_PRESETS = [
    { id: 'none', en: 'None', ar: 'بدون' },
    { id: 'shake', en: 'Camera Shake', ar: 'اهتزاز الكاميرا' },
    { id: 'flash', en: 'Beat Flash', ar: 'ومضة إيقاع' },
    { id: 'blur', en: 'Cinematic Blur', ar: 'تمويه سينمائي' },
    { id: 'glitch', en: 'Retro Glitch / VHS', ar: 'غليتش VHS' },
    { id: 'neon', en: 'Neon Edge Glow', ar: 'توهج الحواف' },
    { id: 'kenburns', en: 'Slow Zoom', ar: 'تقريب بطيء' },
    { id: 'vignettepulse', en: 'Vignette Pulse', ar: 'نبض الإطار' }
  ];

  var COLOR_PRESETS = [
    { id: 'normal', en: 'Normal', ar: 'طبيعي', bright: 100, contrast: 100, sat: 100, sep: 0, hue: 0, vig: 0 },
    { id: 'tealorange', en: 'Cinema Teal', ar: 'سينمائي', bright: 102, contrast: 118, sat: 116, sep: 8, hue: -8, vig: 25 },
    { id: 'sunset', en: 'Warm Sunset', ar: 'غروب دافئ', bright: 106, contrast: 108, sat: 130, sep: 22, hue: -6, vig: 15 },
    { id: 'vivid', en: 'Vivid Pop', ar: 'ألوان زاهية', bright: 104, contrast: 116, sat: 145, sep: 0, hue: 0, vig: 0 },
    { id: 'noir', en: 'Noir B&W', ar: 'نوار أبيض وأسود', bright: 100, contrast: 136, sat: 0, sep: 0, hue: 0, vig: 35 },
    { id: 'vintage90', en: 'Vintage 90s', ar: 'كلاسيك 90s', bright: 104, contrast: 94, sat: 82, sep: 32, hue: 4, vig: 20 },
    { id: 'cyberpunk', en: 'Cyberpunk', ar: 'سايبربانك', bright: 98, contrast: 128, sat: 155, sep: 0, hue: -24, vig: 28 },
    { id: 'golden', en: 'Golden Hour', ar: 'الساعة الذهبية', bright: 108, contrast: 104, sat: 124, sep: 26, hue: -4, vig: 10 },
    { id: 'arctic', en: 'Arctic Cool', ar: 'أزرق بارد', bright: 104, contrast: 110, sat: 92, sep: 0, hue: 14, vig: 10 },
    { id: 'matte', en: 'Matte Film', ar: 'فيلم مطفي', bright: 106, contrast: 86, sat: 88, sep: 12, hue: 0, vig: 18 },
    { id: 'moody', en: 'Moody Dark', ar: 'داكن درامي', bright: 88, contrast: 126, sat: 84, sep: 6, hue: 0, vig: 40 },
    { id: 'pastel', en: 'Pastel Dream', ar: 'باستيل حالم', bright: 114, contrast: 90, sat: 115, sep: 10, hue: 8, vig: 0 },
    { id: 'highcon', en: 'Punch HDR', ar: 'تباين حاد', bright: 102, contrast: 142, sat: 128, sep: 0, hue: 0, vig: 12 },
    { id: 'emerald', en: 'Emerald Lush', ar: 'زمردي', bright: 98, contrast: 112, sat: 118, sep: 0, hue: 18, vig: 18 },
    { id: 'sepia', en: 'Sepia Classic', ar: 'سيبيا', bright: 102, contrast: 105, sat: 65, sep: 75, hue: 0, vig: 25 },
    { id: 'crimson', en: 'Crimson Drama', ar: 'أحمر درامي', bright: 96, contrast: 124, sat: 120, sep: 15, hue: -14, vig: 30 },
    { id: 'crisp', en: 'Crisp Clean', ar: 'نقي واضح', bright: 106, contrast: 112, sat: 110, sep: 0, hue: 0, vig: 0 },
    { id: 'vhs', en: 'Retro Tape', ar: 'شريط قديم', bright: 102, contrast: 96, sat: 132, sep: 18, hue: 10, vig: 32 }
  ];

  var STICKER_ITEMS = [
    { id: 'arrow_curved', kind: 'shape', glyph: '↪', en: 'Curved Arrow', ar: 'سهم منحني' },
    { id: 'arrow_straight', kind: 'shape', glyph: '➜', en: 'CTR Arrow', ar: 'سهم مباشر' },
    { id: 'focus_circle', kind: 'shape', glyph: '◯', en: 'Focus Ring', ar: 'دائرة تركيز' },
    { id: 'highlight_box', kind: 'shape', glyph: '▭', en: 'Highlight Box', ar: 'إطار إبراز' },
    { id: 'speech_bubble', kind: 'shape', glyph: '💬', en: 'Speech Bubble', ar: 'فقاعة كلام' },
    { id: 'promo_badge', kind: 'shape', glyph: '🏷️', en: 'Promo Badge', ar: 'شارة عرض' },
    { id: 'st_subscribe', kind: 'sticker', glyph: '🔔 SUBSCRIBE', en: 'Subscribe', ar: 'اشتراك' },
    { id: 'st_like', kind: 'sticker', glyph: '👍 LIKE', en: 'Like', ar: 'إعجاب' },
    { id: 'st_bell', kind: 'sticker', glyph: '🔔', en: 'Bell', ar: 'جرس' },
    { id: 'st_fire', kind: 'sticker', glyph: '🔥', en: 'Fire', ar: 'نار' },
    { id: 'st_shock', kind: 'sticker', glyph: '😱', en: 'Shock', ar: 'صدمة' },
    { id: 'st_sparkles', kind: 'sticker', glyph: '✨', en: 'Sparkles', ar: 'بريق' },
    { id: 'st_check', kind: 'sticker', glyph: '✅', en: 'Check', ar: 'صح' },
    { id: 'st_cross', kind: 'sticker', glyph: '❌', en: 'Cross', ar: 'خطأ' }
  ];

  var RAIL_TAB_TITLE_KEYS = {
    select: ['ve_title_select', 'Select / Transform'],
    text: ['ve_drawer_text', 'Text & Fonts'],
    image: ['ve_drawer_image', 'Images & Logos'],
    stickers: ['ve_drawer_stickers', 'Stickers & Shapes'],
    filters: ['ve_drawer_filters', 'Filters & VFX'],
    audio: ['ve_drawer_audio', 'Audio & Music'],
    clip: ['ve_drawer_clip', 'Clip & Speed']
  };

  var BG_GRADIENTS = {
    sunset: ['#ff512f', '#dd2476'],
    neon: ['#4f46e5', '#06b6d4'],
    royal: ['#0f172a', '#1d4ed8'],
    pastel: ['#fbcfe8', '#bfdbfe'],
    emerald: ['#064e3b', '#10b981'],
    gold: ['#78350f', '#f59e0b']
  };

  var RECENT_STORAGE_KEY = 'imgsfix_ve_recent_v1';
  var MAX_RECENT_PROJECTS = 5;
  var activeRecentId = '';
  var pendingStartFiles = [];
  var recentSaveTimer = 0;

  /* ============================================================================
     RUNTIME STATE & DOM REFERENCES
     ============================================================================ */
  var mediaSources = new Map(); // id -> { id, kind: 'video'|'image'|'demo', name, url, dataUrl, videoEl, imgEl, audioBuffer, width, height, duration, needsRelink }
  var activeObjectUrls = new Set();
  var idCounter = 1;
  function nextId(prefix) { return (prefix || 'id') + '_' + (idCounter++); }

  var project = {
    aspect: '9:16',
    safeZones: 'off',
    bgMode: 'solid',
    bgColor: '#050811',
    bgGradient: 'sunset',
    videoLocked: false,
    clips: [],       // Track 1
    overlays: [],    // Track 2
    musicClips: [],  // Track 3 [{ id, name, buffer, srcStart, srcEnd, offset, rate, volume, fadeIn, fadeOut, peaks, needsRelink }]
    vfxClips: [],    // Track 4 (FX) [{ id, vfxId, label, intensity, startTime, endTime }]
    videoVol: 100,
    videoMuted: false,
    vfx: 'none',
    vfxIntensity: 75,
    filterPreset: 'normal',
    bright: 100,
    contrast: 100,
    sat: 100,
    sharpen: 0,
    vignette: 0
  };

  var selection = { track: 1, id: null }; // track 1 = clip, 2 = overlay, 3 = music clip, 4 = vfx clip
  var startAspect = '9:16';
  var activeTab = 'select';
  var drawerOpen = false;
  var gizmoVisible = false;
  var playhead = 0;
  var isPlaying = false;
  var rafId = 0;
  var lastTickTs = 0;
  var tlZoom = 1;
  var tlPan = 0;
  var SNAP_THRESHOLD_SEC = 0.15;
  var scissorsMode = false;
  var scissorsHover = null; // { x, y, time, track, hit }
  var rulerHoverTime = null;
  var undoStack = [];
  var redoStack = [];
  var isExporting = false;
  var exportCancelled = false;
  var previewQualityMode = '360'; // 'auto' | '480' | '360' | '240' | '144'
  var autoQualityTier = 360;      // active tier when previewQualityMode === 'auto'
  var PREVIEW_QUAL_ORDER = ['auto', '480', '360', '240', '144'];
  var errorTimer = 0;
  var textUndoTimer = 0;
  var pendingTextUndoSnap = null;

  // Preview Viewport Zoom & Pan state
  var previewZoomMode = 'fit'; // 'fit' | 'custom'
  var previewZoomScale = 1.0;
  var previewPanX = 0;
  var previewPanY = 0;
  var previewPanMode = false;
  var previewPanDrag = null;

  // Web Audio playback graph & Audio-Clock Sync
  var audioCtx = null;
  var playingAudioNodes = [];
  var activeVideoAudioEl = null;
  var audioClockAnchorCtxTime = 0;
  var audioClockAnchorPlayhead = 0;
  var audioClockActive = false;
  var rvfcVideoEl = null;
  var rvfcHandle = 0;

  // 360p Background Video Proxy Engine
  var proxyQueue = [];
  var proxyActiveSrc = null;
  var proxyWorkerRunning = false;
  var proxyResumeWaiters = [];

  // Offscreen scratch canvas for transition / sharpen / pixel processing
  var scratchCanvasA = document.createElement('canvas');
  var scratchCanvasB = document.createElement('canvas');

  // Offscreen static timeline cache (lanes, ruler ticks/labels, clips, waveforms, badges)
  var tlStaticCacheCanvas = document.createElement('canvas');
  var tlStaticDirty = true;
  function invalidateTimelineCache() {
    tlStaticDirty = true;
  }

  // Interactive drag states
  var stageDrag = null; // { track: 1|2, mode: 'move'|'scale-corner'|'scale-x'|'scale-y'|'rotate', itemId, snapGuideX, snapGuideY, curRotDeg, ... }
  var activeStagePointers = new Map();
  var pinchState = null;
  var tlHandleDrag = null; // { side: 'start'|'end', rect, vp }
  var tlClipDrag = null; // { track, id, startClientX, rect, vp, origStart, dur, active, snapTime, curStart }
  var tlPlayheadDrag = false;
  var tlSplitterDrag = null;
  var currentOverlayBox = null; // hit bounds of selected overlay on stage canvas
  var currentClipBox = null; // hit bounds of selected T1 clip on stage canvas
  var lastDrawnClipBox = null; // rendered T1 clip box even when gizmo hidden
  var lastDrawnOverlayBoxes = []; // [{ id, box }] rendered at current stage frame

  var el = {
    mediaInput: $('#veMediaInput'),
    startPickInput: $('#veStartPickInput'),
    startBrowseInput: $('#veStartBrowseInput'),
    logoInput: $('#veLogoInput'),
    stickerInput: $('#veStickerInput'),
    audioInput: $('#veAudioInput'),
    srtInput: $('#veSrtInput'),
    projInput: $('#veProjInput'),
    relinkInput: $('#veRelinkInput'),
    startScreen: $('#veStartScreen'),
    btnStartClose: $('#btnVeStartClose'),
    startAspectPills: $$('[data-ve-start-aspect]'),
    btnStartPickMedia: $('#btnVeStartPickMedia'),
    startPickedLabel: $('#veStartPickedLabel'),
    btnStartBlank: $('#btnVeStartBlank'),
    btnOpenProjStart: $('#btnVeOpenProjStart'),
    recentList: $('#veRecentList'),
    dropzone: $('#veDropzone'),
    btnBrowse: $('#btnVeBrowse'),
    btnDemo: $('#btnVeDemo'),
    errorBanner: $('#veErrorBanner'),
    workspace: $('#veWorkspace'),
    relinkBar: $('#veRelinkBar'),
    studioShell: $('#veStudioShell'),
    drawer: $('#veDrawer'),
    drawerTitle: $('#veDrawerTitle'),
    btnCloseDrawer: $('#btnVeCloseDrawer'),
    tabBtns: $$('.ve-rail-btn[data-ve-tab]'),
    tabPanels: $$('[data-ve-panel]'),
    aspectBtns: $$('[data-ve-aspect]'),
    btnSafeZone: $('#btnVeSafeZone'),
    btnPlaybackQual: $('#btnVePlaybackQual'),
    qualPopover: $('#veQualPopover'),
    qualOpts: $$('[data-ve-qual]'),
    btnShortcuts: $('#btnVeShortcuts'),
    shortcutsPopover: $('#veShortcutsPopover'),
    btnCloseShortcuts: $('#btnVeCloseShortcuts'),
    btnOpenProj: $('#btnVeOpenProj'),
    btnSaveProj: $('#btnVeSaveProj'),
    btnAddMedia: $('#btnVeAddMedia'),
    btnLoadDemoTop: $('#btnVeLoadDemoTop'),
    btnResetAll: $('#btnVeResetAll'),
    exportRes: $('#veExportRes'),
    exportFps: $('#veExportFps'),
    btnExportMp4: $('#btnVeExportMp4'),
    exportProgress: $('#veExportProgress'),
    exportStatus: $('#veExportStatus'),
    exportPct: $('#veExportPct'),
    btnCancelExport: $('#btnVeCancelExport'),
    exportFill: $('#veExportFill'),
    monitorCard: $('#veMonitorCard'),
    stageDim: $('#veStageDim'),
    stageViewport: $('#veStageViewport'),
    stageCanvas: $('#veStageCanvas'),
    proxyPill: $('#veProxyPill'),
    proxyLabel: $('#veProxyLabel'),
    floatingCtx: $('#veFloatingCtx'),
    ctxLabel: $('#veCtxLabel'),
    btnCtxCenter: $('#btnVeCtxCenter'),
    btnCtxReset: $('#btnVeCtxReset'),
    btnCtxSplit: $('#btnVeCtxSplit'),
    btnCtxDup: $('#btnVeCtxDup'),
    btnCtxDel: $('#btnVeCtxDel'),
    tlSplitter: $('#veTlSplitter'),
    timelineCard: $('#veTimelineCard'),
    btnPrevZoomOut: $('#btnVePrevZoomOut'),
    prevZoomPreset: $('#vePrevZoomPreset'),
    prevZoomSlider: $('#vePrevZoomSlider'),
    prevZoomReadout: $('#vePrevZoomReadout'),
    btnPrevZoomIn: $('#btnVePrevZoomIn'),
    btnPrevPan: $('#btnVePrevPan'),
    btnBack1s: $('#btnVeBack1s'),
    btnBack1f: $('#btnVeBack1f'),
    btnPlayPause: $('#btnVePlayPause'),
    playIcon: $('#vePlayIcon'),
    playLabel: $('#vePlayLabel'),
    btnFwd1f: $('#btnVeFwd1f'),
    btnFwd1s: $('#btnVeFwd1s'),
    tcNow: $('#veTcNow'),
    tcTotal: $('#veTcTotal'),
    btnFullscreen: $('#btnVeFullscreen'),
    btnMobPlay: $('#btnMobPlay'),
    btnMobScissors: $('#btnMobScissors'),
    btnMobSplit: $('#btnMobSplit'),
    btnMobDelete: $('#btnMobDelete'),
    btnMobAddText: $('#btnMobAddText'),
    btnMobUndo: $('#btnMobUndo'),
    btnMobExport: $('#btnMobExport'),
    btnScissors: $('#btnVeScissors'),
    btnSplit: $('#btnVeSplit'),
    btnDelete: $('#btnVeDelete'),
    btnCloseGaps: $('#btnVeCloseGaps'),
    btnDuplicate: $('#btnVeDuplicate'),
    btnFreeze: $('#btnVeFreeze'),
    btnMoveLeft: $('#btnVeMoveLeft'),
    btnMoveRight: $('#btnVeMoveRight'),
    lockVideoBtns: $$('[data-ve-lock-video]'),
    btnUndo: $('#btnVeUndo'),
    btnRedo: $('#btnVeRedo'),
    btnZoomOut: $('#btnVeZoomOut'),
    zoomSlider: $('#veZoomSlider'),
    zoomReadout: $('#veZoomReadout'),
    btnZoomIn: $('#btnVeZoomIn'),
    btnZoomFit: $('#btnVeZoomFit'),
    tlStage: $('#veTlStage'),
    tlCanvas: $('#veTlCanvas'),
    handleStart: $('#veHandleStart'),
    handleEnd: $('#veHandleEnd'),
    panRow: $('#vePanRow'),
    panSlider: $('#vePanSlider'),
    clipNameBadge: $('#veClipNameBadge'),
    clipSpeed: $('#veClipSpeed'),
    clipSpeedVal: $('#veClipSpeedVal'),
    clipFraming: $('#veClipFraming'),
    btnRotate90: $('#btnVeRotate90'),
    btnFlipH: $('#btnVeFlipH'),
    btnFlipV: $('#btnVeFlipV'),
    clipScale: $('#veClipScale'),
    clipScaleVal: $('#veClipScaleVal'),
    clipRot: $('#veClipRot'),
    clipRotVal: $('#veClipRotVal'),
    transType: $('#veTransType'),
    transDur: $('#veTransDur'),
    transDurVal: $('#veTransDurVal'),
    bgModeBtns: $$('[data-ve-bg-mode]'),
    bgSwatchBtns: $$('[data-ve-bg-swatch]'),
    canvasBgColor: $('#veCanvasBgColor'),
    bgGradBtns: $$('[data-ve-bg-grad]'),
    btnImportSrt: $('#btnVeImportSrt'),
    btnAddText: $('#btnVeAddText'),
    btnUploadSticker: $('#btnVeUploadSticker'),
    textInput: $('#veTextInput'),
    fontSelect: $('#veFontSelect'),
    textStyleChips: $('#veTextStyleChips'),
    textFill1: $('#veTextFill1'),
    textFill2: $('#veTextFill2'),
    textStroke: $('#veTextStroke'),
    textBg: $('#veTextBg'),
    textAnim: $('#veTextAnim'),
    textAnimOut: $('#veTextAnimOut'),
    overlaySize: $('#veOverlaySize'),
    overlaySizeVal: $('#veOverlaySizeVal'),
    overlayOpacity: $('#veOverlayOpacity'),
    overlayOpacityVal: $('#veOverlayOpacityVal'),
    textScale: $('#veTextScale'),
    textScaleVal: $('#veTextScaleVal'),
    textRot: $('#veTextRot'),
    textRotVal: $('#veTextRotVal'),
    textPosX: $('#veTextPosX'),
    textPosXVal: $('#veTextPosXVal'),
    textPosY: $('#veTextPosY'),
    textPosYVal: $('#veTextPosYVal'),
    logoDropzone: $('#veLogoDropzone'),
    btnAddLogo: $('#btnVeAddLogo'),
    imgSize: $('#veImgSize'),
    imgSizeVal: $('#veImgSizeVal'),
    imgOpacity: $('#veImgOpacity'),
    imgOpacityVal: $('#veImgOpacityVal'),
    imgRadius: $('#veImgRadius'),
    imgRadiusVal: $('#veImgRadiusVal'),
    imgShadow: $('#veImgShadow'),
    imgShadowVal: $('#veImgShadowVal'),
    imgScale: $('#veImgScale'),
    imgScaleVal: $('#veImgScaleVal'),
    imgRot: $('#veImgRot'),
    imgRotVal: $('#veImgRotVal'),
    imgPosX: $('#veImgPosX'),
    imgPosXVal: $('#veImgPosXVal'),
    imgPosY: $('#veImgPosY'),
    imgPosYVal: $('#veImgPosYVal'),
    imgBlend: $('#veImgBlend'),
    imgAnim: $('#veImgAnim'),
    imgAnimOut: $('#veImgAnimOut'),
    stickerLibrary: $('#veStickerLibrary'),
    stickerColor: $('#veStickerColor'),
    stickerStroke: $('#veStickerStroke'),
    stickerAnim: $('#veStickerAnim'),
    stickerAnimOut: $('#veStickerAnimOut'),
    stickerSize: $('#veStickerSize'),
    stickerSizeVal: $('#veStickerSizeVal'),
    stickerOpacity: $('#veStickerOpacity'),
    stickerOpacityVal: $('#veStickerOpacityVal'),
    stickerScale: $('#veStickerScale'),
    stickerScaleVal: $('#veStickerScaleVal'),
    stickerRot: $('#veStickerRot'),
    stickerRotVal: $('#veStickerRotVal'),
    stickerPosX: $('#veStickerPosX'),
    stickerPosXVal: $('#veStickerPosXVal'),
    stickerPosY: $('#veStickerPosY'),
    stickerPosYVal: $('#veStickerPosYVal'),
    stickerRadius: $('#veStickerRadius'),
    stickerRadiusVal: $('#veStickerRadiusVal'),
    stickerBlend: $('#veStickerBlend'),
    btnResetColor: $('#btnVeResetColor'),
    btnAddVfx: $('#btnVeAddVfx'),
    vfxChips: $('#veVfxChips'),
    vfxIntensity: $('#veVfxIntensity'),
    vfxIntensityVal: $('#veVfxIntensityVal'),
    filterChips: $('#veFilterChips'),
    colBright: $('#veColBright'),
    colBrightVal: $('#veColBrightVal'),
    colContrast: $('#veColContrast'),
    colContrastVal: $('#veColContrastVal'),
    colSat: $('#veColSat'),
    colSatVal: $('#veColSatVal'),
    colSharpen: $('#veColSharpen'),
    colSharpenVal: $('#veColSharpenVal'),
    colVignette: $('#veColVignette'),
    colVignetteVal: $('#veColVignetteVal'),
    btnMuteAudioClip: $('#btnVeMuteAudioClip'),
    btnMuteVideo: $('#btnVeMuteVideo'),
    btnClearAudio: $('#btnVeClearAudio'),
    musicTitle: $('#veMusicTitle'),
    musicMeta: $('#veMusicMeta'),
    btnAddAudio: $('#btnVeAddAudio'),
    vidVol: $('#veVidVol'),
    vidVolVal: $('#veVidVolVal'),
    musicVol: $('#veMusicVol'),
    musicVolVal: $('#veMusicVolVal'),
    musicFadeIn: $('#veMusicFadeIn'),
    musicFadeInVal: $('#veMusicFadeInVal'),
    musicFadeOut: $('#veMusicFadeOut'),
    musicFadeOutVal: $('#veMusicFadeOutVal'),
    sfxBtns: $$('[data-ve-sfx]')
  };

  /* ============================================================================
     SECURITY: SVG DOM SANITIZER & FILE VALIDATION
     ============================================================================ */
  function showError(msg) {
    if (errorTimer) {
      clearTimeout(errorTimer);
      errorTimer = 0;
    }
    if (!el.errorBanner) {
      showToast(msg, 'err');
      return;
    }
    while (el.errorBanner.firstChild) {
      el.errorBanner.removeChild(el.errorBanner.firstChild);
    }
    var msgSpan = document.createElement('span');
    msgSpan.className = 've-error-msg';
    msgSpan.textContent = String(msg || '');
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 've-error-close';
    closeBtn.setAttribute('aria-label', tr('ve_btn_close', 'Close'));
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', clearError);
    el.errorBanner.appendChild(msgSpan);
    el.errorBanner.appendChild(closeBtn);
    el.errorBanner.classList.remove('hide');
    errorTimer = setTimeout(clearError, 3500);
  }

  function clearError() {
    if (errorTimer) {
      clearTimeout(errorTimer);
      errorTimer = 0;
    }
    if (el.errorBanner) {
      while (el.errorBanner.firstChild) {
        el.errorBanner.removeChild(el.errorBanner.firstChild);
      }
      el.errorBanner.classList.add('hide');
    }
  }

  function isSafeHttpUrl(rawUrl) {
    try {
      var parsed = new URL(String(rawUrl || ''), window.location.origin);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (_e) {
      return false;
    }
  }

  function sanitizeSvgText(rawSvgText) {
    var parser = new DOMParser();
    var doc = parser.parseFromString(String(rawSvgText || ''), 'image/svg+xml');
    if (!doc || doc.querySelector('parsererror')) return null;
    var root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg') return null;

    var blockedTags = {
      script: 1, iframe: 1, object: 1, embed: 1, foreignobject: 1,
      link: 1, meta: 1, base: 1, audio: 1, video: 1, html: 1, body: 1
    };

    function cleanNode(node) {
      if (!node || node.nodeType !== 1) return;
      var tag = node.nodeName.toLowerCase();
      if (blockedTags[tag]) {
        if (node.parentNode) node.parentNode.removeChild(node);
        return;
      }
      if (tag === 'style') {
        var cssText = node.textContent || '';
        if (/url\s*\(|@import|expression\s*\(|javascript:|https?:\/\//i.test(cssText)) {
          node.textContent = cssText
            .replace(/url\s*\([^)]*\)/gi, '')
            .replace(/@import[^;]*;?/gi, '')
            .replace(/expression\s*\([^)]*\)/gi, '');
        }
      }
      var attrs = Array.prototype.slice.call(node.attributes || []);
      for (var i = 0; i < attrs.length; i++) {
        var attr = attrs[i];
        var name = attr.name.toLowerCase();
        var val = (attr.value || '').trim();
        if (name.indexOf('on') === 0) {
          node.removeAttribute(attr.name);
          continue;
        }
        if (name === 'xmlns' || name === 'xmlns:xlink') {
          if (val !== 'http://www.w3.org/2000/svg' && val !== 'http://www.w3.org/1999/xlink') {
            node.removeAttribute(attr.name);
          }
          continue;
        }
        if (name === 'style') {
          var cleanStyle = val
            .replace(/url\s*\([^)]*\)/gi, '')
            .replace(/expression\s*\([^)]*\)/gi, '')
            .replace(/javascript\s*:[^;]*/gi, '')
            .replace(/https?:\/\/[^;\s)]*/gi, '');
          if (cleanStyle.trim()) node.setAttribute('style', cleanStyle);
          else node.removeAttribute('style');
          continue;
        }
        if (name === 'href' || name === 'xlink:href' || name === 'src') {
          var safeHref = val === '' || val.charAt(0) === '#' ||
            /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val);
          if (!safeHref) {
            node.removeAttribute(attr.name);
          }
          continue;
        }
        if (/javascript:|vbscript:|data:text\/html|url\s*\(|expression\s*\(|https?:\/\//i.test(val)) {
          node.removeAttribute(attr.name);
        }
      }
      var children = Array.prototype.slice.call(node.children || []);
      for (var j = 0; j < children.length; j++) {
        cleanNode(children[j]);
      }
    }

    cleanNode(root);
    return new XMLSerializer().serializeToString(root);
  }

  function registerObjectUrl(url) {
    if (url) activeObjectUrls.add(url);
    return url;
  }

  function revokeObjectUrl(url) {
    if (!url) return;
    try { URL.revokeObjectURL(url); } catch (_e) {}
    activeObjectUrls.delete(url);
  }

  function unloadVideoEl(vid) {
    if (!vid) return;
    try {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    } catch (_e) {}
  }

  function syncProxyPillUI() {
    if (!el.proxyPill) return;
    el.proxyPill.classList.add('hide');
  }

  function clearSourceLastFrameCache(src) {
    if (!src) return;
    src._lastFrameCaptureTs = 0;
    if (src.lastFrameCanvas) {
      src.lastFrameCanvas.width = 0;
      src.lastFrameCanvas.height = 0;
      src.lastFrameCanvas = null;
    }
  }

  function captureSourceLastFrame(src, mediaEl) {
    if (!src || src.kind !== 'video' || !mediaEl) return;
    if (mediaEl.seeking || mediaEl.readyState < 2) return;
    var nowTs = performance.now();
    if (isPlaying && src.lastFrameCanvas && src.lastFrameCanvas.width > 0 && (nowTs - (src._lastFrameCaptureTs || 0)) < 500) {
      return;
    }
    var mw = mediaEl.videoWidth || src.width || 0;
    var mh = mediaEl.videoHeight || src.height || 0;
    if (!mw || !mh) return;
    var targetShort = getActivePreviewShortSide();
    var minDim = Math.max(1, Math.min(mw, mh));
    var sc = Math.min(1, targetShort / minDim);
    var cw = Math.max(2, Math.round(mw * sc));
    var ch = Math.max(2, Math.round(mh * sc));
    if (!src.lastFrameCanvas) {
      src.lastFrameCanvas = document.createElement('canvas');
    }
    var cache = src.lastFrameCanvas;
    if (cache.width !== cw || cache.height !== ch) {
      cache.width = cw;
      cache.height = ch;
    }
    var cctx = cache.getContext('2d');
    if (cctx) {
      cctx.clearRect(0, 0, cw, ch);
      cctx.drawImage(mediaEl, 0, 0, cw, ch);
      src._lastFrameCaptureTs = nowTs;
    }
  }

  function wakeProxyWaiters() {
    while (proxyResumeWaiters.length > 0) {
      var fn = proxyResumeWaiters.shift();
      try { fn(); } catch (_e) {}
    }
  }

  async function pauseProxyIfBusy(src) {
    while ((isPlaying || isExporting) && (!src || (!src.proxyCancelled && mediaSources.has(src.id)))) {
      await new Promise(function (resolve) {
        var settled = false;
        function finish() {
          if (settled) return;
          settled = true;
          clearTimeout(tmo);
          resolve();
        }
        var tmo = setTimeout(finish, 400);
        proxyResumeWaiters.push(finish);
      });
      if (!isPlaying && !isExporting) {
        await new Promise(function (r) { setTimeout(r, 40); });
      }
    }
  }

  function unloadSourceProxy(src) {
    if (!src) return;
    src.proxyCancelled = true;
    src.proxyQueued = false;
    src.proxyBuilding = false;
    var qIdx = proxyQueue.indexOf(src);
    if (qIdx !== -1) proxyQueue.splice(qIdx, 1);
    if (proxyActiveSrc === src) proxyActiveSrc = null;
    if (src.proxyVideoEl) {
      unloadVideoEl(src.proxyVideoEl);
      src.proxyVideoEl = null;
    }
    if (src.proxyUrl) {
      revokeObjectUrl(src.proxyUrl);
      src.proxyUrl = '';
    }
    wakeProxyWaiters();
    syncProxyPillUI();
  }

  function getDrawableVideoEl(src, exportMode) {
    if (!src || src.kind !== 'video') return null;
    if (!exportMode && src.proxyVideoEl && !src.proxyVideoEl.error) {
      return src.proxyVideoEl;
    }
    return src.videoEl || null;
  }

  function maybeBuildVideoProxy(src) {
    return;
  }

  async function processProxyQueue() {
    if (proxyWorkerRunning) return;
    proxyWorkerRunning = true;
    try {
      while (proxyQueue.length > 0) {
        await pauseProxyIfBusy(null);
        if (proxyQueue.length === 0) break;
        var src = proxyQueue.shift();
        if (!src) continue;
        src.proxyQueued = false;
        if (src.proxyCancelled || !mediaSources.has(src.id) || src.needsRelink || !src.url) continue;

        proxyActiveSrc = src;
        src.proxyBuilding = true;
        syncProxyPillUI();

        var decoderVid = null;
        var proxyCanvas = null;
        var encoder = null;
        var tempProxyUrl = '';
        try {
          var sw = Math.max(2, src.width || 1080);
          var sh = Math.max(2, src.height || 1920);
          var scale = Math.min(1, 360 / Math.max(1, Math.min(sw, sh)));
          var pw = Math.max(2, Math.round((sw * scale) / 2) * 2);
          var ph = Math.max(2, Math.round((sh * scale) / 2) * 2);
          var fps = 24;
          var vidCfg = await detectVideoConfig(pw, ph, fps);
          if (!vidCfg || src.proxyCancelled || !mediaSources.has(src.id)) continue;

          var proxyCfg = Object.assign({}, vidCfg, {
            bitrate: 900000,
            framerate: fps
          });

          decoderVid = document.createElement('video');
          decoderVid.preload = 'auto';
          decoderVid.muted = true;
          decoderVid.playsInline = true;
          decoderVid.crossOrigin = 'anonymous';
          decoderVid.src = src.url;

          var loadedOk = await new Promise(function (resolve) {
            if (!decoderVid) return resolve(false);
            if (decoderVid.readyState >= 2) return resolve(true);
            var done = false;
            var finish = function (ok) {
              if (done) return;
              done = true;
              clearTimeout(tmo);
              if (decoderVid) {
                decoderVid.removeEventListener('loadeddata', onOk);
                decoderVid.removeEventListener('error', onErr);
              }
              resolve(ok);
            };
            var onOk = function () { finish(true); };
            var onErr = function () { finish(false); };
            var tmo = setTimeout(function () { finish(decoderVid && decoderVid.readyState >= 2); }, 10000);
            decoderVid.addEventListener('loadeddata', onOk, { once: true });
            decoderVid.addEventListener('error', onErr, { once: true });
          });

          if (!loadedOk || src.proxyCancelled || !mediaSources.has(src.id)) continue;

          var target = new ArrayBufferTarget();
          var muxer = new Muxer({
            target: target,
            video: { codec: 'avc', width: pw, height: ph, frameRate: fps },
            audio: undefined,
            fastStart: 'in-memory',
            firstTimestampBehavior: 'offset'
          });

          var encErr = null;
          encoder = new VideoEncoder({
            output: function (chunk, meta) { muxer.addVideoChunk(chunk, meta); },
            error: function (e) { encErr = e; }
          });
          encoder.configure(proxyCfg);

          proxyCanvas = document.createElement('canvas');
          proxyCanvas.width = pw;
          proxyCanvas.height = ph;
          var pCtx = proxyCanvas.getContext('2d');

          var dur = Math.max(MIN_CLIP_DUR, Math.min(MAX_TIMELINE_SEC, src.duration || decoderVid.duration || 5));
          var totalFrames = Math.max(1, Math.round(dur * fps));
          var frameUs = Math.round(1000000 / fps);

          for (var f = 0; f < totalFrames; f++) {
            if (isPlaying || isExporting) {
              await pauseProxyIfBusy(src);
            }
            if (src.proxyCancelled || !mediaSources.has(src.id) || encErr) break;
            var tFrame = Math.min(dur - 0.005, f / fps);
            await seekVideoDeterministic(decoderVid, tFrame);
            if (src.proxyCancelled || !mediaSources.has(src.id) || encErr) break;

            pCtx.clearRect(0, 0, pw, ph);
            pCtx.drawImage(decoderVid, 0, 0, pw, ph);

            var vFrame = new VideoFrame(proxyCanvas, {
              timestamp: f * frameUs,
              duration: frameUs
            });
            try {
              encoder.encode(vFrame, { keyFrame: f % 12 === 0 });
            } finally {
              vFrame.close();
            }

            if (encoder.encodeQueueSize > 8 || f % 4 === 3) {
              await new Promise(function (r) { setTimeout(r, 0); });
            }
          }

          if (src.proxyCancelled || !mediaSources.has(src.id) || encErr) {
            try { encoder.close(); } catch (_e) {}
            encoder = null;
            continue;
          }

          await encoder.flush();
          encoder.close();
          encoder = null;
          muxer.finalize();

          if (src.proxyCancelled || !mediaSources.has(src.id)) continue;

          var proxyBlob = new Blob([target.buffer], { type: 'video/mp4' });
          tempProxyUrl = registerObjectUrl(URL.createObjectURL(proxyBlob));

          var readyProxyEl = document.createElement('video');
          readyProxyEl.preload = 'auto';
          readyProxyEl.muted = true;
          readyProxyEl.playsInline = true;
          readyProxyEl.crossOrigin = 'anonymous';
          readyProxyEl.src = tempProxyUrl;

          var proxyLoaded = await new Promise(function (resolve) {
            if (readyProxyEl.readyState >= 2) return resolve(true);
            var done = false;
            var finish = function (ok) {
              if (done) return;
              done = true;
              clearTimeout(tmo);
              readyProxyEl.removeEventListener('loadeddata', onOk);
              readyProxyEl.removeEventListener('error', onErr);
              resolve(ok);
            };
            var onOk = function () { finish(true); };
            var onErr = function () { finish(false); };
            var tmo = setTimeout(function () { finish(readyProxyEl.readyState >= 2); }, 8000);
            readyProxyEl.addEventListener('loadeddata', onOk, { once: true });
            readyProxyEl.addEventListener('error', onErr, { once: true });
          });

          if (!proxyLoaded || src.proxyCancelled || !mediaSources.has(src.id)) {
            unloadVideoEl(readyProxyEl);
            revokeObjectUrl(tempProxyUrl);
            tempProxyUrl = '';
            continue;
          }

          try { readyProxyEl.currentTime = Math.min(dur, Math.max(0, playhead)); } catch (_e) {}
          src.proxyUrl = tempProxyUrl;
          src.proxyVideoEl = readyProxyEl;
          tempProxyUrl = '';
          if (!isExporting) renderStage(playhead, false);
        } catch (_err) {
          if (tempProxyUrl) revokeObjectUrl(tempProxyUrl);
        } finally {
          if (encoder) {
            try { encoder.close(); } catch (_e) {}
          }
          if (proxyCanvas) {
            proxyCanvas.width = 0;
            proxyCanvas.height = 0;
          }
          if (decoderVid) unloadVideoEl(decoderVid);
          src.proxyBuilding = false;
          if (proxyActiveSrc === src) proxyActiveSrc = null;
          syncProxyPillUI();
        }
      }
    } finally {
      proxyActiveSrc = null;
      proxyWorkerRunning = false;
      syncProxyPillUI();
    }
  }

  function cleanupUnreferencedSources() {
    var used = new Set();
    project.clips.forEach(function (c) { used.add(c.sourceId); });
    project.overlays.forEach(function (o) { if (o.sourceId) used.add(o.sourceId); });
    [undoStack, redoStack].forEach(function (stack) {
      stack.forEach(function (snap) {
        if (!snap) return;
        if (Array.isArray(snap.clips)) snap.clips.forEach(function (c) { if (c && c.sourceId) used.add(c.sourceId); });
        if (Array.isArray(snap.overlays)) snap.overlays.forEach(function (o) { if (o && o.sourceId) used.add(o.sourceId); });
      });
    });
    mediaSources.forEach(function (src, id) {
      if (!used.has(id)) {
        unloadSourceProxy(src);
        clearSourceLastFrameCache(src);
        if (src.videoEl) {
          unloadVideoEl(src.videoEl);
        }
        if (src.url) revokeObjectUrl(src.url);
        src.audioBuffer = null;
        mediaSources.delete(id);
      }
    });
  }

  function cleanupAllMemory() {
    stopPlayback();
    proxyQueue.length = 0;
    proxyActiveSrc = null;
    mediaSources.forEach(function (src) {
      unloadSourceProxy(src);
      clearSourceLastFrameCache(src);
      if (src.videoEl) {
        unloadVideoEl(src.videoEl);
      }
      if (src.url) revokeObjectUrl(src.url);
      src.audioBuffer = null;
    });
    mediaSources.clear();
    wakeProxyWaiters();
    activeObjectUrls.forEach(function (u) {
      try { URL.revokeObjectURL(u); } catch (_e) {}
    });
    activeObjectUrls.clear();
    scratchCanvasA.width = 0; scratchCanvasA.height = 0;
    scratchCanvasB.width = 0; scratchCanvasB.height = 0;
    tlStaticCacheCanvas.width = 0; tlStaticCacheCanvas.height = 0;
    tlStaticDirty = true;
    syncProxyPillUI();
  }

  /* ============================================================================
     TIMELINE COMPUTATION & FREE-GAP HELPERS
     ============================================================================ */
  function clipDur(c) {
    return Math.max(MIN_CLIP_DUR, (c.srcEnd - c.srcStart) / Math.max(0.25, c.speed || 1));
  }

  function musicClipRate(m) {
    return Math.max(0.25, Math.min(3.0, Number(m && m.rate) || 1));
  }

  function musicClipDur(m) {
    if (!m) return MIN_CLIP_DUR;
    return Math.max(MIN_CLIP_DUR, (m.srcEnd - m.srcStart) / musicClipRate(m));
  }

  function normalizeSafeZonesMode(v) {
    if (v === 'tiktok' || v === 'reels' || v === 'shorts') return v;
    if (v === true) return 'reels';
    return 'off';
  }

  function normalizeClipProps(c, fallbackStart) {
    if (!c) return c;
    if (typeof c.startTime !== 'number' || !Number.isFinite(c.startTime)) {
      c.startTime = Math.max(0, fallbackStart || 0);
    }
    if (typeof c.posX !== 'number' || !Number.isFinite(c.posX)) c.posX = 0.5;
    if (typeof c.posY !== 'number' || !Number.isFinite(c.posY)) c.posY = 0.5;
    if (typeof c.scale !== 'number' || !Number.isFinite(c.scale)) c.scale = 1.0;
    return c;
  }

  function getClipLayout() {
    var cursor = 0;
    var items = project.clips.map(function (c, idx) {
      normalizeClipProps(c, cursor);
      var d = clipDur(c);
      var st = Math.max(0, c.startTime);
      cursor = Math.max(cursor, st + d);
      return { clip: c, index: idx, start: st, end: st + d, duration: d };
    });
    items.sort(function (a, b) {
      return a.start - b.start || a.index - b.index;
    });
    return items;
  }

  function getMaxTrack1End() {
    var layout = getClipLayout();
    var maxEnd = 0;
    for (var i = 0; i < layout.length; i++) {
      if (layout[i].end > maxEnd) maxEnd = layout[i].end;
    }
    return maxEnd;
  }

  function getTotalDuration() {
    var maxEnd = getMaxTrack1End();
    for (var oi = 0; oi < project.overlays.length; oi++) {
      if (project.overlays[oi].endTime > maxEnd) maxEnd = project.overlays[oi].endTime;
    }
    for (var vi = 0; vi < project.vfxClips.length; vi++) {
      if (project.vfxClips[vi].endTime > maxEnd) maxEnd = project.vfxClips[vi].endTime;
    }
    for (var mi = 0; mi < project.musicClips.length; mi++) {
      var m = project.musicClips[mi];
      var mEnd = m.offset + musicClipDur(m);
      if (mEnd > maxEnd) maxEnd = mEnd;
    }
    return Math.min(MAX_TIMELINE_SEC, maxEnd);
  }

  function getTimelineCanvasDuration() {
    return Math.min(MAX_TIMELINE_SEC, Math.max(getTotalDuration() + 10, 60));
  }

  function getSnapCandidates(excludeTrack, excludeId) {
    var pts = [0, playhead];
    var layout = getClipLayout();
    for (var i = 0; i < layout.length; i++) {
      var it = layout[i];
      if (excludeTrack === 1 && it.clip.id === excludeId) continue;
      pts.push(it.start, it.end);
    }
    for (var oi = 0; oi < project.overlays.length; oi++) {
      var ov = project.overlays[oi];
      if (excludeTrack === 2 && ov.id === excludeId) continue;
      pts.push(ov.startTime, ov.endTime);
    }
    for (var vi = 0; vi < project.vfxClips.length; vi++) {
      var vc = project.vfxClips[vi];
      if (excludeTrack === 4 && vc.id === excludeId) continue;
      pts.push(vc.startTime, vc.endTime);
    }
    for (var mi = 0; mi < project.musicClips.length; mi++) {
      var m = project.musicClips[mi];
      if (excludeTrack === 3 && m.id === excludeId) continue;
      pts.push(m.offset, m.offset + musicClipDur(m));
    }
    return pts;
  }

  function findNearestSnap(targetT, candidates) {
    var bestDist = SNAP_THRESHOLD_SEC + 0.0001;
    var bestPt = null;
    for (var i = 0; i < candidates.length; i++) {
      var d = Math.abs(targetT - candidates[i]);
      if (d < bestDist) {
        bestDist = d;
        bestPt = candidates[i];
      }
    }
    return bestPt;
  }

  function getActiveClip() {
    if (selection.track === 1 && selection.id) {
      for (var i = 0; i < project.clips.length; i++) {
        if (project.clips[i].id === selection.id) return project.clips[i];
      }
    }
    var layout = getClipLayout();
    for (var j = 0; j < layout.length; j++) {
      if (playhead >= layout[j].start && playhead <= layout[j].end) return layout[j].clip;
    }
    return layout[0] ? layout[0].clip : null;
  }

  function getActiveOverlay() {
    if (selection.track === 2 && selection.id) {
      for (var i = 0; i < project.overlays.length; i++) {
        if (project.overlays[i].id === selection.id) return project.overlays[i];
      }
    }
    for (var j = project.overlays.length - 1; j >= 0; j--) {
      if (playhead >= project.overlays[j].startTime && playhead <= project.overlays[j].endTime) {
        return project.overlays[j];
      }
    }
    return project.overlays[0] || null;
  }

  function getActiveVfxClip() {
    if (selection.track === 4 && selection.id) {
      for (var i = 0; i < project.vfxClips.length; i++) {
        if (project.vfxClips[i].id === selection.id) return project.vfxClips[i];
      }
    }
    for (var j = project.vfxClips.length - 1; j >= 0; j--) {
      if (playhead >= project.vfxClips[j].startTime && playhead <= project.vfxClips[j].endTime) {
        return project.vfxClips[j];
      }
    }
    return project.vfxClips[0] || null;
  }

  function getEffectiveVfxAt(t) {
    for (var j = project.vfxClips.length - 1; j >= 0; j--) {
      var vc = project.vfxClips[j];
      if (t >= vc.startTime && t <= vc.endTime && vc.vfxId && vc.vfxId !== 'none') {
        return {
          vfxId: vc.vfxId,
          intensity: Math.max(0.1, Math.min(1, (vc.intensity !== undefined ? vc.intensity : 75) / 100))
        };
      }
    }
    return {
      vfxId: project.vfx || 'none',
      intensity: Math.max(0.1, Math.min(1, (project.vfxIntensity !== undefined ? project.vfxIntensity : 75) / 100))
    };
  }

  function getActiveMusicClip() {
    if (selection.track === 3 && selection.id) {
      for (var i = 0; i < project.musicClips.length; i++) {
        if (project.musicClips[i].id === selection.id) return project.musicClips[i];
      }
    }
    for (var j = 0; j < project.musicClips.length; j++) {
      var m = project.musicClips[j];
      var mEnd = m.offset + musicClipDur(m);
      if (playhead >= m.offset && playhead <= mEnd) return m;
    }
    return project.musicClips[0] || null;
  }

  function syncDrawerState() {
    if (el.drawer) {
      el.drawer.classList.toggle('is-open', drawerOpen);
      el.drawer.setAttribute('aria-hidden', drawerOpen ? 'false' : 'true');
    }
    var effectiveTab = drawerOpen ? activeTab : 'select';
    el.tabBtns.forEach(function (btn) {
      var isAct = btn.dataset.veTab === effectiveTab;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });
    el.tabPanels.forEach(function (panel) {
      panel.classList.toggle('is-active', drawerOpen && panel.dataset.vePanel === activeTab);
    });
    if (el.drawerTitle && drawerOpen) {
      var meta = RAIL_TAB_TITLE_KEYS[activeTab] || RAIL_TAB_TITLE_KEYS.text;
      el.drawerTitle.textContent = tr(meta[0], meta[1]);
    }
  }

  function closeDrawer() {
    drawerOpen = false;
    activeTab = 'select';
    syncDrawerState();
  }

  function openDrawer(tabId) {
    var norm = tabId === 'vfx' ? 'filters' : tabId;
    if (!norm || norm === 'select') {
      closeDrawer();
      return;
    }
    activeTab = norm;
    drawerOpen = true;
    syncDrawerState();
  }

  function setActiveTab(tabId, shouldOpen) {
    var norm = tabId === 'vfx' ? 'filters' : tabId;
    if (!norm || norm === 'select') {
      closeDrawer();
      return;
    }
    activeTab = norm;
    if (typeof shouldOpen === 'boolean') drawerOpen = shouldOpen;
    syncDrawerState();
  }

  function toggleRailTab(tabId) {
    var norm = tabId === 'vfx' ? 'filters' : tabId;
    if (!norm || norm === 'select') {
      closeDrawer();
      return;
    }
    if (drawerOpen && activeTab === norm) {
      closeDrawer();
    } else {
      openDrawer(norm);
    }
  }

  function hideSelectionGizmo(keepSelection) {
    gizmoVisible = false;
    if (!keepSelection) {
      selection = { track: 1, id: null };
      invalidateTimelineCache();
    }
    syncFloatingContextBar();
  }

  function syncFloatingContextBar() {
    if (!el.floatingCtx) return;
    if (isPlaying || !gizmoVisible || !el.workspace || el.workspace.classList.contains('hide')) {
      el.floatingCtx.classList.add('hide');
      return;
    }
    var item = null;
    var labelTxt = '';
    if (selection.track === 2 && selection.id) {
      item = project.overlays.find(function (o) { return o.id === selection.id; });
      if (item) labelTxt = item.kind === 'text' ? (item.text || 'Text') : (item.label || item.glyph || 'Layer');
    } else if (selection.track === 1 && selection.id) {
      item = project.clips.find(function (c) { return c.id === selection.id; });
      if (item) labelTxt = item.label || 'Clip';
    }
    if (!item) {
      el.floatingCtx.classList.add('hide');
      return;
    }
    if (el.ctxLabel) el.ctxLabel.textContent = String(labelTxt).slice(0, 18);
    el.floatingCtx.classList.remove('hide');
  }

  function formatTC(sec) {
    var s = Math.max(0, Number(sec) || 0);
    var mins = Math.floor(s / 60);
    var secs = Math.floor(s % 60);
    var cs = Math.floor((s % 1) * 100);
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
  }

  /* ============================================================================
     UNDO / REDO SNAPSHOTS
     ============================================================================ */
  function cloneMusicClip(m) {
    return {
      id: m.id,
      name: m.name,
      linkedClipId: m.linkedClipId || '',
      sourceVideoId: m.sourceVideoId || '',
      srcClipStart: m.srcClipStart || 0,
      srcClipEnd: m.srcClipEnd || 0,
      buffer: m.buffer,
      srcStart: m.srcStart,
      srcEnd: m.srcEnd,
      offset: m.offset,
      rate: musicClipRate(m),
      volume: m.volume,
      fadeIn: m.fadeIn,
      fadeOut: m.fadeOut,
      muted: !!m.muted,
      needsRelink: !!m.needsRelink,
      peaks: m.peaks
    };
  }

  function findLinkedAudioForClip(clip) {
    if (!clip) return null;
    if (clip.linkedAudioId) {
      var byDirect = project.musicClips.find(function (m) { return m && m.id === clip.linkedAudioId; });
      if (byDirect) return byDirect;
    }
    var byBackRef = project.musicClips.find(function (m) { return m && m.linkedClipId === clip.id; });
    if (byBackRef) return byBackRef;
    if (clip.sourceId) {
      return project.musicClips.find(function (m) {
        return m && !m.linkedClipId && m.sourceVideoId === clip.sourceId &&
          Math.abs((m.offset || 0) - (clip.startTime || 0)) < 0.25;
      }) || null;
    }
    return null;
  }

  function shiftLinkedAudioForClip(clip, deltaT) {
    if (!clip || !Number.isFinite(deltaT) || Math.abs(deltaT) < 0.0001) return;
    var aud = findLinkedAudioForClip(clip);
    if (!aud) return;
    aud.offset = Math.max(0, Math.min(MAX_TIMELINE_SEC - MIN_CLIP_DUR, (aud.offset || 0) + deltaT));
  }

  function cloneProjectState() {
    return {
      aspect: project.aspect,
      safeZones: normalizeSafeZonesMode(project.safeZones),
      bgMode: project.bgMode || 'solid',
      bgColor: project.bgColor || '#050811',
      bgGradient: project.bgGradient || 'sunset',
      videoLocked: !!project.videoLocked,
      clips: project.clips.map(function (c) { return Object.assign({}, c); }),
      overlays: project.overlays.map(function (o) { return Object.assign({}, o); }),
      vfxClips: project.vfxClips.map(function (v) { return Object.assign({}, v); }),
      musicClips: project.musicClips.map(cloneMusicClip),
      videoVol: project.videoVol,
      videoMuted: project.videoMuted,
      vfx: project.vfx,
      vfxIntensity: project.vfxIntensity,
      filterPreset: project.filterPreset,
      bright: project.bright,
      contrast: project.contrast,
      sat: project.sat,
      sharpen: project.sharpen,
      vignette: project.vignette,
      selection: Object.assign({}, selection),
      playhead: playhead
    };
  }

  function flushPendingTextUndo() {
    if (textUndoTimer) {
      clearTimeout(textUndoTimer);
      textUndoTimer = 0;
    }
    if (pendingTextUndoSnap) {
      undoStack.push(pendingTextUndoSnap);
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      redoStack.length = 0;
      pendingTextUndoSnap = null;
      syncUndoButtons();
      scheduleRecentSave();
    }
  }

  function pushUndo() {
    flushPendingTextUndo();
    undoStack.push(cloneProjectState());
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack.length = 0;
    invalidateTimelineCache();
    syncUndoButtons();
    scheduleRecentSave();
  }

  function restoreSnapshot(snap) {
    if (!snap) return;
    stopPlayback();
    project.aspect = snap.aspect;
    project.safeZones = normalizeSafeZonesMode(snap.safeZones);
    project.bgMode = snap.bgMode || 'solid';
    project.bgColor = snap.bgColor || '#050811';
    project.bgGradient = snap.bgGradient || 'sunset';
    project.videoLocked = !!snap.videoLocked;
    project.clips = snap.clips.map(function (c) { return Object.assign({}, c); });
    project.overlays = snap.overlays.map(function (o) { return Object.assign({}, o); });
    project.vfxClips = (snap.vfxClips || []).map(function (v) { return Object.assign({}, v); });
    project.musicClips = (snap.musicClips || []).map(cloneMusicClip);
    project.videoVol = snap.videoVol;
    project.videoMuted = snap.videoMuted;
    project.vfx = snap.vfx;
    project.vfxIntensity = snap.vfxIntensity !== undefined ? snap.vfxIntensity : 75;
    project.filterPreset = snap.filterPreset;
    project.bright = snap.bright;
    project.contrast = snap.contrast;
    project.sat = snap.sat;
    project.sharpen = snap.sharpen;
    project.vignette = snap.vignette;
    selection = Object.assign({}, snap.selection);
    if (project.videoLocked && selection.track === 1) gizmoVisible = false;
    playhead = Math.min(getTotalDuration(), Math.max(0, snap.playhead || 0));
    invalidateTimelineCache();
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
  }

  function doUndo() {
    flushPendingTextUndo();
    if (!undoStack.length) return;
    redoStack.push(cloneProjectState());
    var prev = undoStack.pop();
    restoreSnapshot(prev);
    syncUndoButtons();
  }

  function doRedo() {
    flushPendingTextUndo();
    if (!redoStack.length) return;
    undoStack.push(cloneProjectState());
    var nxt = redoStack.pop();
    restoreSnapshot(nxt);
    syncUndoButtons();
  }

  function syncUndoButtons() {
    if (el.btnUndo) el.btnUndo.disabled = undoStack.length === 0;
    if (el.btnRedo) el.btnRedo.disabled = redoStack.length === 0;
    if (el.btnMobUndo) el.btnMobUndo.disabled = undoStack.length === 0;
  }

  /* ============================================================================
     AUDIO CONTEXT & DECODING HELPERS
     ============================================================================ */
  function ensureAudioCtx() {
    if (!audioCtx) {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      if (Ctor) audioCtx = new Ctor();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      try { audioCtx.resume(); } catch (_e) {}
    }
    return audioCtx;
  }

  function extractPeaks(buffer, count) {
    var bars = Math.max(16, count || 200);
    var out = new Float32Array(bars);
    if (!buffer || !buffer.length || !buffer.numberOfChannels) return out;
    var chData = buffer.getChannelData(0);
    var chData2 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    var len = chData.length;
    var step = Math.max(1, Math.floor(len / bars));
    var stride = Math.max(1, Math.floor(step / 64));
    var maxPeak = 0.001;
    for (var i = 0; i < bars; i++) {
      var start = Math.floor((i / bars) * len);
      var end = Math.min(len, Math.floor(((i + 1) / bars) * len));
      var pk = 0;
      for (var j = start; j < end; j += stride) {
        var v = Math.abs(chData[j]);
        if (chData2) {
          var v2 = Math.abs(chData2[j]);
          if (v2 > v) v = v2;
        }
        if (v > pk) pk = v;
      }
      out[i] = pk;
      if (pk > maxPeak) maxPeak = pk;
    }
    if (maxPeak > 0) {
      for (var k = 0; k < bars; k++) {
        out[k] = Math.min(1, out[k] / maxPeak);
      }
    }
    return out;
  }

  function sliceAudioBuffer(ctx, srcBuf, segStart, segEnd) {
    if (!ctx || !srcBuf || !srcBuf.length) return null;
    var sr = srcBuf.sampleRate || 44100;
    var totalDur = srcBuf.duration || 0;
    var s0 = Math.max(0, Math.min(totalDur, segStart || 0));
    var s1 = Math.max(s0 + 0.05, Math.min(totalDur, (segEnd !== undefined && segEnd !== null) ? segEnd : totalDur));
    var startFrame = Math.floor(s0 * sr);
    var endFrame = Math.min(srcBuf.length, Math.ceil(s1 * sr));
    var frameCount = Math.max(1, endFrame - startFrame);
    var numCh = Math.max(1, Math.min(2, srcBuf.numberOfChannels || 1));
    var out = ctx.createBuffer(numCh, frameCount, sr);
    for (var ch = 0; ch < numCh; ch++) {
      var srcData = srcBuf.getChannelData(Math.min(ch, srcBuf.numberOfChannels - 1));
      out.getChannelData(ch).set(srcData.subarray(startFrame, endFrame));
    }
    return out;
  }

  async function extractSegmentAudioBuffer(file, segStart, segEnd) {
    try {
      if (!file || file.size > MAX_AUDIO_EXTRACT_BYTES) return null;
      var ctx = ensureAudioCtx();
      if (!ctx) return null;
      var ab = await file.arrayBuffer();
      var decoded = await ctx.decodeAudioData(ab);
      ab = null;
      if (!decoded || !Number.isFinite(decoded.duration) || decoded.duration < 0.08 || decoded.numberOfChannels < 1) {
        return null;
      }
      var segBuf = sliceAudioBuffer(ctx, decoded, segStart, segEnd);
      decoded = null;
      return segBuf;
    } catch (_e) {
      return null;
    }
  }

  function isVideoFile(file) {
    if (!file) return false;
    if (file.type && file.type.indexOf('video/') === 0) return true;
    var ext = (String(file.name || '').split('.').pop() || '').toLowerCase();
    return ['mp4', 'webm', 'mov', 'mkv', 'ogg', 'avi', 'wmv', 'flv', '3gp', 'm4v', 'ts', 'mpg', 'mpeg'].indexOf(ext) !== -1;
  }

  /* ============================================================================
     FILE IMPORT: VIDEO (MAX 5 MIN), IMAGE, SVG, AUDIO & DEMO
     ============================================================================ */
  function createClipObject(src, maxAllowedDur, startOffset, opts) {
    var o = opts || {};
    var segStart = Math.max(0, Number(o.srcStart) || 0);
    var segEnd = o.srcEnd !== undefined
      ? Math.max(segStart + MIN_CLIP_DUR, Number(o.srcEnd))
      : (src.kind === 'image' ? Math.min(3.5, maxAllowedDur) : Math.min(src.duration, maxAllowedDur));
    var span = Math.max(MIN_CLIP_DUR, segEnd - segStart);
    if (maxAllowedDur && span > maxAllowedDur) {
      segEnd = segStart + Math.max(MIN_CLIP_DUR, maxAllowedDur);
    }
    return {
      id: nextId('clip'),
      sourceId: src.id,
      label: src.name,
      kind: src.kind,
      startTime: Math.max(0, startOffset || 0),
      srcStart: segStart,
      srcEnd: segEnd,
      speed: 1.0,
      framing: 'cover',
      posX: 0.5,
      posY: 0.5,
      scale: 1.0,
      rotation: 0,
      flipH: false,
      flipV: false,
      audioSeparated: !!o.audioSeparated,
      linkedAudioId: o.linkedAudioId || '',
      transition: 'dissolve',
      transDur: 0.4
    };
  }

  function disposeSourceMemory(src) {
    if (!src) return;
    unloadSourceProxy(src);
    clearSourceLastFrameCache(src);
    if (src.videoEl) {
      unloadVideoEl(src.videoEl);
    }
    if (src.url) revokeObjectUrl(src.url);
    src.audioBuffer = null;
  }

  function probeVideoFileMetadata(file) {
    return new Promise(function (resolve, reject) {
      var url = registerObjectUrl(URL.createObjectURL(file));
      var vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.playsInline = true;
      vid.muted = true;
      vid.crossOrigin = 'anonymous';
      vid.src = url;

      var timer = setTimeout(function () {
        revokeObjectUrl(url);
        try { vid.removeAttribute('src'); vid.load(); } catch (_e) {}
        reject(new Error('Video metadata timeout'));
      }, 18000);

      vid.onloadedmetadata = function () {
        clearTimeout(timer);
        var rawDur = Number(vid.duration);
        var dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 5.0;
        resolve({
          url: url,
          videoEl: vid,
          duration: dur,
          width: vid.videoWidth || 1080,
          height: vid.videoHeight || 1920
        });
      };

      vid.onerror = function () {
        clearTimeout(timer);
        revokeObjectUrl(url);
        reject(new Error('Video load error'));
      };
    });
  }

  async function loadMediaFiles(fileList) {
    if (!fileList || !fileList.length) return;
    clearError();
    var files = Array.prototype.slice.call(fileList);
    var addedAny = false;
    var separatedAudioCount = 0;
    var hadExisting = project.clips.length > 0 || project.overlays.length > 0 || project.musicClips.length > 0 || project.vfxClips.length > 0;
    if (hadExisting) pushUndo();

    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var appendStart = getMaxTrack1End();
      var remaining = MAX_TIMELINE_SEC - appendStart;
      if (remaining < MIN_CLIP_DUR) {
        showError(tr('ve.err.totalDurationExceeded', 'Total project duration cannot exceed 5 minutes.'));
        break;
      }
      var ext = (file.name.split('.').pop() || '').toLowerCase();
      var isSvg = file.type === 'image/svg+xml' || ext === 'svg';
      var isImg = !isSvg && (file.type.indexOf('image/') === 0 || ['png', 'jpg', 'jpeg', 'webp', 'gif'].indexOf(ext) !== -1);
      var isVid = isVideoFile(file);

      if (!isSvg && !isImg && !isVid) {
        showError(tr('ve_err_unsupported', 'Unsupported file format. Please choose a supported video (MP4, MOV, WebM) or image (PNG, JPG, WebP, GIF, SVG).'));
        continue;
      }

      try {
        if (isVid) {
          if (file.size > MAX_VIDEO_BYTES) {
            showError(tr('ve_err_size', 'This file is too large to open smoothly. Please choose a smaller file.'));
            continue;
          }
          var probe = await probeVideoFileMetadata(file);
          var rawDur = Math.max(MIN_CLIP_DUR, probe.duration || 5.0);
          if (!Number.isFinite(probe.duration) || probe.duration <= 0 || rawDur > MAX_TIMELINE_SEC + 0.05) {
            disposeSourceMemory(probe);
            showError(tr('ve.err.durationExceeded', 'This video is longer than 5 minutes. Please choose a clip that is 5 minutes or shorter.'));
            continue;
          }
          if (appendStart + rawDur > MAX_TIMELINE_SEC + 0.05) {
            disposeSourceMemory(probe);
            showError(tr('ve.err.totalDurationExceeded', 'Total project duration cannot exceed 5 minutes.'));
            break;
          }

          var segStart = 0;
          var segEnd = rawDur;
          var segDur = Math.max(MIN_CLIP_DUR, segEnd - segStart);

          probe.videoEl.preload = 'auto';
          probe.videoEl.muted = true;
          try { probe.videoEl.currentTime = 0.01; } catch (_e) {}

          var srcId = nextId('src');
          var segAudioBuf = await extractSegmentAudioBuffer(file, segStart, segEnd);
          var hasSeparatedAudio = !!segAudioBuf;

          var srcObj = {
            id: srcId,
            kind: 'video',
            name: file.name,
            url: probe.url,
            dataUrl: '',
            videoEl: probe.videoEl,
            proxyUrl: '',
            proxyVideoEl: null,
            proxyCancelled: false,
            lastFrameCanvas: null,
            imgEl: null,
            audioBuffer: null,
            peaks: null,
            width: probe.width || 1080,
            height: probe.height || 1920,
            duration: rawDur,
            needsRelink: false
          };
          mediaSources.set(srcId, srcObj);
          maybeBuildVideoProxy(srcObj);

          var clip = createClipObject(srcObj, remaining, appendStart, {
            srcStart: segStart,
            srcEnd: segEnd,
            audioSeparated: hasSeparatedAudio
          });
          project.clips.push(clip);

          if (hasSeparatedAudio) {
            var audClip = {
              id: nextId('aud'),
              name: file.name,
              linkedClipId: clip.id,
              sourceVideoId: srcId,
              srcClipStart: segStart,
              srcClipEnd: segEnd,
              buffer: segAudioBuf,
              srcStart: 0,
              srcEnd: Math.min(segAudioBuf.duration, segDur),
              offset: appendStart,
              rate: 1.0,
              volume: 100,
              fadeIn: 0,
              fadeOut: 0,
              muted: false,
              peaks: extractPeaks(segAudioBuf, 240)
            };
            clip.linkedAudioId = audClip.id;
            project.musicClips.push(audClip);
            separatedAudioCount++;
          }

          selection = { track: 1, id: clip.id };
          addedAny = true;
        } else {
          if (file.size > MAX_IMAGE_BYTES) {
            showError(tr('ve_err_size', 'This file is too large to open smoothly. Please choose a smaller file.'));
            continue;
          }
          var imgSrc = await createImageSource(file, isSvg);
          var neededImgDur = Math.max(MIN_CLIP_DUR, Math.min(3.5, imgSrc.duration || 3.5));
          if (appendStart + neededImgDur > MAX_TIMELINE_SEC + 0.001) {
            disposeSourceMemory(imgSrc);
            showError(tr('ve.err.totalDurationExceeded', 'Total project duration cannot exceed 5 minutes.'));
            break;
          }
          mediaSources.set(imgSrc.id, imgSrc);
          var imgClip = createClipObject(imgSrc, remaining, appendStart);
          project.clips.push(imgClip);
          selection = { track: 1, id: imgClip.id };
          addedAny = true;
        }
      } catch (err) {
        console.error(err);
        showError(tr('ve_err_decode', 'Unable to open this video or image format. Please use a standard MP4, MOV, or WebM file.'));
      }
    }

    if (addedAny) {
      gizmoVisible = false;
      closeDrawer();
      if (!hadExisting) {
        undoStack.length = 0;
        redoStack.length = 0;
        playhead = 0;
        resetPreviewZoomPan();
      }
      openWorkspace();
      saveCurrentProjectToRecent();
      showToast(
        separatedAudioCount > 0
          ? tr('ve_audio_sep_ok', 'Video added to T1 & Audio separated to T3!')
          : tr('ve_loaded_ok', 'Media added to Track 1'),
        'ok'
      );
    } else if (hadExisting) {
      undoStack.pop();
      syncUndoButtons();
    }
  }

  async function createVideoSource(file) {
    var probe = await probeVideoFileMetadata(file);
    var rawDur = Math.max(MIN_CLIP_DUR, probe.duration || 5.0);
    probe.videoEl.preload = 'auto';
    probe.videoEl.muted = true;
    try { probe.videoEl.currentTime = 0.01; } catch (_e) {}
    return {
      id: nextId('src'),
      kind: 'video',
      name: file.name,
      url: probe.url,
      dataUrl: '',
      videoEl: probe.videoEl,
      lastFrameCanvas: null,
      imgEl: null,
      audioBuffer: null,
      peaks: null,
      width: probe.width || 1080,
      height: probe.height || 1920,
      duration: rawDur,
      needsRelink: false
    };
  }

  function rasterizeImageToDataUrl(img, maxDim, preferPng) {
    var nw = Math.max(1, img.naturalWidth || img.width || 1080);
    var nh = Math.max(1, img.naturalHeight || img.height || 1080);
    var scale = Math.min(1, maxDim / Math.max(nw, nh));
    var rw = Math.max(1, Math.round(nw * scale));
    var rh = Math.max(1, Math.round(nh * scale));
    var c = document.createElement('canvas');
    c.width = rw;
    c.height = rh;
    var cx = c.getContext('2d');
    cx.drawImage(img, 0, 0, rw, rh);
    var mime = preferPng ? 'image/png' : 'image/webp';
    var url = '';
    try {
      url = c.toDataURL(mime, preferPng ? undefined : 0.88);
    } catch (_e) {
      url = c.toDataURL('image/png');
    }
    c.width = 0; c.height = 0;
    return { dataUrl: url, width: rw, height: rh };
  }

  async function createImageSource(file, isSvg) {
    var blobToLoad = file;
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    var isGif = !isSvg && (file.type === 'image/gif' || ext === 'gif');
    var hasAlpha = isSvg || file.type === 'image/png' || file.type === 'image/webp' || ext === 'png' || ext === 'webp';

    if (isSvg) {
      var raw = await file.text();
      var cleaned = sanitizeSvgText(raw);
      if (!cleaned) throw new Error('Invalid or unsafe SVG');
      blobToLoad = new Blob([cleaned], { type: 'image/svg+xml' });
    }

    return new Promise(function (resolve, reject) {
      var rawUrl = registerObjectUrl(URL.createObjectURL(blobToLoad));
      var rawImg = new Image();
      rawImg.onload = function () {
        if (isGif) {
          var gifThumb = rasterizeImageToDataUrl(rawImg, MAX_EMBED_IMG_DIM, true);
          resolve({
            id: nextId('src'),
            kind: 'image',
            name: file.name,
            url: rawUrl,
            dataUrl: gifThumb.dataUrl,
            videoEl: null,
            imgEl: rawImg,
            audioBuffer: null,
            peaks: null,
            width: rawImg.naturalWidth || 1080,
            height: rawImg.naturalHeight || 1080,
            duration: 3.5,
            needsRelink: false
          });
          return;
        }

        // Rasterize sanitized SVG and capped images cleanly onto offscreen PNG/canvas
        var nw = Math.max(1, rawImg.naturalWidth || 1024);
        var nh = Math.max(1, rawImg.naturalHeight || 1024);
        var scale = Math.min(1, MAX_IMAGE_DIM / Math.max(nw, nh));
        var rw = Math.max(1, Math.round(nw * scale));
        var rh = Math.max(1, Math.round(nh * scale));
        var rc = document.createElement('canvas');
        rc.width = rw;
        rc.height = rh;
        var rctx = rc.getContext('2d');
        rctx.drawImage(rawImg, 0, 0, rw, rh);

        var embed = rasterizeImageToDataUrl(rawImg, MAX_EMBED_IMG_DIM, hasAlpha);
        rc.toBlob(function (pngBlob) {
          rc.width = 0; rc.height = 0;
          revokeObjectUrl(rawUrl);
          if (!pngBlob) {
            reject(new Error('Image rasterize error'));
            return;
          }
          var cleanUrl = registerObjectUrl(URL.createObjectURL(pngBlob));
          var cleanImg = new Image();
          cleanImg.onload = function () {
            resolve({
              id: nextId('src'),
              kind: 'image',
              name: file.name,
              url: cleanUrl,
              dataUrl: embed.dataUrl,
              videoEl: null,
              imgEl: cleanImg,
              audioBuffer: null,
              peaks: null,
              width: rw,
              height: rh,
              duration: 3.5,
              needsRelink: false
            });
          };
          cleanImg.onerror = function () {
            revokeObjectUrl(cleanUrl);
            reject(new Error('Image clean decode error'));
          };
          cleanImg.src = cleanUrl;
        }, hasAlpha ? 'image/png' : 'image/jpeg', 0.92);
      };
      rawImg.onerror = function () {
        revokeObjectUrl(rawUrl);
        reject(new Error('Image load error'));
      };
      rawImg.src = rawUrl;
    });
  }

  async function loadOverlayLogoFile(file) {
    if (!file) return;
    clearError();
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    var isSvg = file.type === 'image/svg+xml' || ext === 'svg';
    var isImg = !isSvg && (file.type.indexOf('image/') === 0 || ['png', 'jpg', 'jpeg', 'webp'].indexOf(ext) !== -1);
    if (!isSvg && !isImg) {
      showError(tr('ve_err_unsupported', 'Unsupported format — use PNG, JPG, WebP, or SVG.'));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      showError(tr('ve_err_size', 'This file is too large to open smoothly. Please choose a smaller file.'));
      return;
    }
    try {
      var src = await createImageSource(file, isSvg);
      mediaSources.set(src.id, src);
      pushUndo();
      var total = Math.max(3, getTotalDuration());
      var st = Math.min(Math.max(0, playhead), Math.max(0, total - 0.8));
      var en = Math.min(MAX_TIMELINE_SEC, st + Math.max(MIN_OVERLAY_DUR, Math.min(4.0, total - st)));
      var item = {
        id: nextId('ov'),
        kind: 'image',
        sourceId: src.id,
        label: file.name,
        srcStart: 0,
        startTime: st,
        endTime: Math.max(st + MIN_OVERLAY_DUR, en),
        x: 0.5,
        y: 0.42,
        scale: 1.0,
        scaleX: 1.0,
        scaleY: 1.0,
        size: 240,
        rotation: 0,
        opacity: 100,
        borderRadius: 0,
        shadowBlur: 0,
        blendMode: 'source-over',
        anim: 'pop',
        animIn: 'pop',
        animOut: 'none',
        fill1: '#ffffff'
      };
      project.overlays.push(item);
      selection = { track: 2, id: item.id };
      gizmoVisible = true;
      openDrawer('image');
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      showToast(tr('ve_logo_added', 'Image / Logo overlay added to Track 2'), 'ok');
    } catch (_e) {
      showError(tr('ve_err_svg', 'Unable to load image or SVG file.'));
    }
  }

  async function loadOverlayStickerFile(file) {
    if (!file) return;
    clearError();
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    var isSvg = file.type === 'image/svg+xml' || ext === 'svg';
    var isImg = !isSvg && (file.type.indexOf('image/') === 0 || ['png', 'jpg', 'jpeg', 'webp', 'gif'].indexOf(ext) !== -1);
    var isVid = isVideoFile(file);
    if (!isSvg && !isImg && !isVid) {
      showError(tr('ve_err_unsupported', 'Unsupported file format. Please choose a supported video (MP4, MOV, WebM) or image (PNG, JPG, WebP, GIF, SVG).'));
      return;
    }
    if (!isVid && file.size > MAX_IMAGE_BYTES) {
      showError(tr('ve_err_size', 'This file is too large to open smoothly. Please choose a smaller file.'));
      return;
    }
    if (isVid && file.size > MAX_VIDEO_BYTES) {
      showError(tr('ve_err_size', 'This file is too large to open smoothly. Please choose a smaller file.'));
      return;
    }
    try {
      var ovSrcStart = 0;
      var src = null;
      var ovSpan = 3.5;
      if (isVid) {
        var ovProbe = await probeVideoFileMetadata(file);
        var ovRawDur = Math.max(MIN_CLIP_DUR, ovProbe.duration || 5.0);
        if (!Number.isFinite(ovProbe.duration) || ovProbe.duration <= 0 || ovRawDur > MAX_TIMELINE_SEC + 0.05) {
          disposeSourceMemory(ovProbe);
          showError(tr('ve.err.durationExceeded', 'This video is longer than 5 minutes. Please choose a clip that is 5 minutes or shorter.'));
          return;
        }
        ovSpan = ovRawDur;
        ovProbe.videoEl.preload = 'auto';
        ovProbe.videoEl.muted = true;
        try { ovProbe.videoEl.currentTime = 0.01; } catch (_e) {}
        src = {
          id: nextId('src'),
          kind: 'video',
          name: file.name,
          url: ovProbe.url,
          dataUrl: '',
          videoEl: ovProbe.videoEl,
          proxyUrl: '',
          proxyVideoEl: null,
          proxyCancelled: false,
          lastFrameCanvas: null,
          imgEl: null,
          audioBuffer: null,
          peaks: null,
          width: ovProbe.width || 1080,
          height: ovProbe.height || 1920,
          duration: ovRawDur,
          needsRelink: false
        };
      } else {
        src = await createImageSource(file, isSvg);
      }
      mediaSources.set(src.id, src);
      if (src.kind === 'video') maybeBuildVideoProxy(src);
      pushUndo();
      var total = Math.max(3, getTotalDuration());
      var st = Math.min(Math.max(0, playhead), Math.max(0, total - 0.8));
      var span = isVid ? Math.min(ovSpan, Math.max(1.5, total - st)) : Math.min(3.5, Math.max(1.0, total - st));
      var en = Math.min(MAX_TIMELINE_SEC, st + Math.max(MIN_OVERLAY_DUR, span));
      var item = {
        id: nextId('ov'),
        kind: isVid ? 'video' : 'image',
        sourceId: src.id,
        label: file.name,
        srcStart: ovSrcStart,
        startTime: st,
        endTime: Math.max(st + MIN_OVERLAY_DUR, en),
        x: 0.5,
        y: 0.48,
        scale: 1.0,
        scaleX: 1.0,
        scaleY: 1.0,
        size: isVid ? 300 : 260,
        rotation: 0,
        opacity: 100,
        borderRadius: isVid ? 12 : 0,
        shadowBlur: 0,
        blendMode: 'source-over',
        anim: 'none',
        animIn: 'none',
        animOut: 'none',
        fill1: '#ffffff'
      };
      project.overlays.push(item);
      selection = { track: 2, id: item.id };
      gizmoVisible = true;
      setActiveTab(isVid ? 'stickers' : 'image');
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      showToast(tr('ve_pip_added', 'PiP Video / Image overlay added above main track'), 'ok');
    } catch (err) {
      showError(isVid ? tr('ve_err_decode', 'Unable to open this video or image format. Please use a standard MP4, MOV, or WebM file.') : tr('ve_err_svg', 'Unable to load image or SVG file.'));
    }
  }

  async function loadAudioTrackFile(file) {
    if (!file) return;
    clearError();
    if (file.size > MAX_AUDIO_BYTES) {
      showError(tr('ve_err_size', 'This file is too large to open smoothly. Please choose a smaller file.'));
      return;
    }
    var ctx = ensureAudioCtx();
    if (!ctx) {
      showError(tr('ve_err_no_webaudio', 'Audio playback is unavailable in this browser.'));
      return;
    }
    try {
      var ab = await file.arrayBuffer();
      var buffer = await ctx.decodeAudioData(ab.slice(0));
      pushUndo();
      var totalTl = Math.max(getTotalDuration(), 10);
      var lastEnd = 0;
      for (var i = 0; i < project.musicClips.length; i++) {
        var mc = project.musicClips[i];
        lastEnd = Math.max(lastEnd, mc.offset + musicClipDur(mc));
      }
      var startOffset = project.musicClips.length ? Math.min(Math.max(0, lastEnd), Math.max(0, totalTl - MIN_CLIP_DUR)) : 0;
      var maxDur = Math.min(buffer.duration, Math.max(MIN_CLIP_DUR, totalTl - startOffset), MAX_TIMELINE_SEC - startOffset);
      var audClip = {
        id: nextId('aud'),
        name: file.name,
        buffer: buffer,
        srcStart: 0,
        srcEnd: Math.min(buffer.duration, Math.max(MIN_CLIP_DUR, maxDur)),
        offset: startOffset,
        rate: 1.0,
        volume: 65,
        fadeIn: 1.0,
        fadeOut: 1.5,
        peaks: extractPeaks(buffer, 240)
      };
      project.musicClips.push(audClip);
      selection = { track: 3, id: audClip.id };
      setActiveTab('audio');
      syncAllUI();
      renderTimeline();
      showToast(tr('ve_music_added', 'Audio added to Track 3'), 'ok');
    } catch (_e) {
      showError(tr('ve_err_decode', 'Unable to open this audio file. Please try MP3, WAV, or M4A.'));
    }
  }

  /* ============================================================================
     .SRT SUBTITLE IMPORTER & PROCEDURAL WEB AUDIO SFX
     ============================================================================ */
  function parseSrtTimestamp(tc) {
    var m = String(tc || '').trim().match(/^(\d{1,3}):(\d{2}):(\d{2})(?:[,.](\d{1,3}))?$/);
    if (!m) return NaN;
    var hh = Number(m[1]);
    var mm = Number(m[2]);
    var ss = Number(m[3]);
    var msStr = (m[4] || '0').padEnd(3, '0').slice(0, 3);
    var ms = Number(msStr);
    if (!Number.isFinite(hh) || !Number.isFinite(mm) || !Number.isFinite(ss) || !Number.isFinite(ms)) return NaN;
    return hh * 3600 + mm * 60 + ss + ms / 1000;
  }

  async function importSrtFile(file) {
    if (!file) return;
    clearError();
    if (file.size > 2 * 1024 * 1024) {
      showError(tr('ve_err_srt_size', 'Subtitle file is too large (max 2 MB).'));
      return;
    }
    try {
      var raw = await file.text();
      var cleaned = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      var blocks = cleaned.split(/\n\s*\n+/);
      var parsedItems = [];

      for (var i = 0; i < blocks.length && parsedItems.length < 200; i++) {
        var lines = blocks[i].split('\n').map(function (ln) { return ln.trim(); }).filter(Boolean);
        if (!lines.length) continue;
        var timeIdx = -1;
        var sSec = NaN;
        var eSec = NaN;
        for (var li = 0; li < Math.min(2, lines.length); li++) {
          var tm = lines[li].match(/(\d{1,3}:\d{2}:\d{2}(?:[,.]\d{1,3})?)\s*-->\s*(\d{1,3}:\d{2}:\d{2}(?:[,.]\d{1,3})?)/);
          if (tm) {
            sSec = parseSrtTimestamp(tm[1]);
            eSec = parseSrtTimestamp(tm[2]);
            timeIdx = li;
            break;
          }
        }
        if (timeIdx < 0 || !Number.isFinite(sSec) || !Number.isFinite(eSec)) continue;
        var capLines = lines.slice(timeIdx + 1).map(function (ln) {
          return ln.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
        }).filter(Boolean);
        if (!capLines.length) continue;

        var st = Math.max(0, Math.min(MAX_TIMELINE_SEC - MIN_OVERLAY_DUR, sSec));
        var en = Math.max(st + MIN_OVERLAY_DUR, Math.min(MAX_TIMELINE_SEC, eSec));
        parsedItems.push({
          startTime: st,
          endTime: en,
          text: capLines.join('\n').slice(0, 220)
        });
      }

      if (!parsedItems.length) {
        showError(tr('ve_err_srt', 'No valid subtitle entries found in this .SRT file.'));
        return;
      }

      pushUndo();
      var style = TEXT_STYLES.find(function (s) { return s.id === 'subtitle'; }) || TEXT_STYLES[0];
      var isAr = isArabicLang();
      var lastOvId = null;

      for (var pi = 0; pi < parsedItems.length; pi++) {
        var sub = parsedItems[pi];
        var subOv = {
          id: nextId('ov'),
          kind: 'text',
          text: sub.text,
          font: isAr ? 'Cairo' : 'Montserrat',
          styleId: style.id,
          fill1: style.fill1,
          fill2: style.fill2,
          grad: !!style.grad,
          stroke: style.stroke,
          strokeW: style.strokeW,
          bgMode: style.bgMode,
          bg: style.bg,
          shadow: !!style.shadow,
          anim: 'fade',
          animIn: 'fade',
          animOut: 'fade',
          size: 46,
          opacity: 100,
          x: 0.5,
          y: 0.82,
          scale: 1,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          startTime: sub.startTime,
          endTime: sub.endTime
        };
        project.overlays.push(subOv);
        if (!lastOvId) lastOvId = subOv.id;
      }

      selection = { track: 2, id: lastOvId };
      gizmoVisible = true;
      openDrawer('text');
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      showToast(tr('ve_srt_loaded', 'Subtitles added to Track 2!'), 'ok');
    } catch (_e) {
      showError(tr('ve_err_srt', 'No valid subtitle entries found in this .SRT file.'));
    }
  }

  async function generateSfxAudioBuffer(kind) {
    var sr = 44100;
    var durMap = { whoosh: 0.55, pop: 0.16, ding: 0.85, swoosh: 0.45, click: 0.09, bass: 1.1 };
    var dur = durMap[kind] || 0.45;
    var OffCtor = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OffCtor) return null;
    var frames = Math.max(1024, Math.ceil(sr * dur));
    var offCtx = new OffCtor(2, frames, sr);

    var makeNoiseBuffer = function () {
      var nb = offCtx.createBuffer(2, frames, sr);
      for (var ch = 0; ch < 2; ch++) {
        var data = nb.getChannelData(ch);
        for (var i = 0; i < frames; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      }
      return nb;
    };

    if (kind === 'whoosh' || kind === 'swoosh') {
      var nSrc = offCtx.createBufferSource();
      nSrc.buffer = makeNoiseBuffer();
      var filt = offCtx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = kind === 'whoosh' ? 2.2 : 3.2;
      if (kind === 'whoosh') {
        filt.frequency.setValueAtTime(220, 0);
        filt.frequency.exponentialRampToValueAtTime(1400, dur * 0.48);
        filt.frequency.exponentialRampToValueAtTime(360, dur);
      } else {
        filt.frequency.setValueAtTime(2400, 0);
        filt.frequency.exponentialRampToValueAtTime(280, dur);
      }
      var gn = offCtx.createGain();
      gn.gain.setValueAtTime(0.001, 0);
      gn.gain.linearRampToValueAtTime(0.65, dur * (kind === 'whoosh' ? 0.42 : 0.2));
      gn.gain.exponentialRampToValueAtTime(0.001, dur);
      nSrc.connect(filt);
      filt.connect(gn);
      gn.connect(offCtx.destination);
      nSrc.start(0);
    } else if (kind === 'pop' || kind === 'click') {
      var osc = offCtx.createOscillator();
      osc.type = kind === 'pop' ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(kind === 'pop' ? 480 : 1250, 0);
      osc.frequency.exponentialRampToValueAtTime(kind === 'pop' ? 110 : 260, dur);
      var gp = offCtx.createGain();
      gp.gain.setValueAtTime(0.001, 0);
      gp.gain.linearRampToValueAtTime(0.75, 0.008);
      gp.gain.exponentialRampToValueAtTime(0.001, dur);
      osc.connect(gp);
      gp.connect(offCtx.destination);
      osc.start(0);
      osc.stop(dur);
    } else if (kind === 'ding') {
      var freqs = [880, 1318.5, 1760];
      var gains = [0.45, 0.24, 0.14];
      for (var fi = 0; fi < freqs.length; fi++) {
        var dOsc = offCtx.createOscillator();
        dOsc.type = 'sine';
        dOsc.frequency.setValueAtTime(freqs[fi], 0);
        var dg = offCtx.createGain();
        dg.gain.setValueAtTime(0.001, 0);
        dg.gain.linearRampToValueAtTime(gains[fi], 0.012);
        dg.gain.exponentialRampToValueAtTime(0.0008, dur / (1 + fi * 0.25));
        dOsc.connect(dg);
        dg.connect(offCtx.destination);
        dOsc.start(0);
        dOsc.stop(dur);
      }
    } else if (kind === 'bass') {
      var bOsc = offCtx.createOscillator();
      bOsc.type = 'sine';
      bOsc.frequency.setValueAtTime(135, 0);
      bOsc.frequency.exponentialRampToValueAtTime(36, dur * 0.72);
      var bg = offCtx.createGain();
      bg.gain.setValueAtTime(0.001, 0);
      bg.gain.linearRampToValueAtTime(0.88, 0.015);
      bg.gain.exponentialRampToValueAtTime(0.001, dur);
      bOsc.connect(bg);
      bg.connect(offCtx.destination);
      bOsc.start(0);
      bOsc.stop(dur);
    }

    return await offCtx.startRendering();
  }

  async function insertProceduralSfx(kind) {
    var allowed = ['whoosh', 'pop', 'ding', 'swoosh', 'click', 'bass'];
    if (allowed.indexOf(kind) === -1) return;
    clearError();
    try {
      var buf = await generateSfxAudioBuffer(kind);
      if (!buf) {
        showError(tr('ve_err_no_webaudio', 'Audio playback is unavailable in this browser.'));
        return;
      }
      var label = tr('ve_sfx_' + kind, kind.charAt(0).toUpperCase() + kind.slice(1));
      var t = Math.min(MAX_TIMELINE_SEC - MIN_CLIP_DUR, Math.max(0, playhead));
      pushUndo();
      var mc = {
        id: nextId('aud'),
        name: 'SFX · ' + label,
        buffer: buf,
        srcStart: 0,
        srcEnd: Math.max(MIN_CLIP_DUR, buf.duration),
        offset: t,
        rate: 1.0,
        volume: 90,
        fadeIn: 0,
        fadeOut: 0.04,
        muted: false,
        peaks: extractPeaks(buf, 80)
      };
      project.musicClips.push(mc);
      selection = { track: 3, id: mc.id };
      gizmoVisible = false;

      // Immediate crisp preview ping so user hears the SFX
      var ctx = ensureAudioCtx();
      if (ctx) {
        try {
          var pSrc = ctx.createBufferSource();
          pSrc.buffer = buf;
          var pg = ctx.createGain();
          pg.gain.value = 0.75;
          pSrc.connect(pg);
          pg.connect(ctx.destination);
          pSrc.start();
        } catch (_e) {}
      }

      if (isPlaying) scheduleWebAudioPlayback(playhead);
      syncAllUI();
      renderTimeline();
      showToast(tr('ve_sfx_added', 'Sound effect added at playhead!'), 'ok');
    } catch (_e) {
      showError(tr('ve_err_no_webaudio', 'Audio playback is unavailable in this browser.'));
    }
  }

  function createSynthBeatBuffer() {
    var ctx = ensureAudioCtx();
    var sr = ctx ? ctx.sampleRate : 44100;
    var dur = 9.0;
    var len = Math.floor(sr * dur);
    var buf = ctx
      ? ctx.createBuffer(2, len, sr)
      : { sampleRate: sr, numberOfChannels: 2, length: len, duration: dur, getChannelData: function () { return new Float32Array(len); } };

    if (!ctx) return buf;
    var L = buf.getChannelData(0);
    var R = buf.getChannelData(1);
    var bpm = 120;
    var beatSec = 60 / bpm;
    var chordFreqs = [220, 261.63, 329.63, 196, 246.94, 293.66, 174.61, 220, 261.63];

    for (var i = 0; i < len; i++) {
      var t = i / sr;
      var beatIdx = Math.floor(t / beatSec);
      var beatPos = (t % beatSec) / beatSec;
      // Punchy kick on every beat
      var kickEnv = Math.exp(-beatPos * 14);
      var kickFreq = 52 + 120 * Math.exp(-beatPos * 35);
      var kick = Math.sin(2 * Math.PI * kickFreq * (t % beatSec)) * kickEnv * 0.45;
      // Snappy hi-hat on off-beats
      var hatPos = ((t + beatSec * 0.5) % beatSec) / beatSec;
      var hatEnv = Math.exp(-hatPos * 28);
      var hat = (Math.sin(i * 1.37) * Math.cos(i * 2.91)) * hatEnv * 0.14;
      // Warm synth chord pad
      var barIdx = Math.floor(t / (beatSec * 2)) % chordFreqs.length;
      var f1 = chordFreqs[barIdx];
      var pad = (Math.sin(2 * Math.PI * f1 * t) + 0.5 * Math.sin(2 * Math.PI * f1 * 1.5 * t)) * 0.16 * (0.7 + 0.3 * Math.sin(t * 2));
      var val = Math.max(-0.9, Math.min(0.9, kick + hat + pad));
      L[i] = val;
      R[i] = val * 0.96 + pad * 0.05;
    }
    return buf;
  }

  function loadDemoReelsProject() {
    clearError();
    cleanupAllMemory();
    undoStack.length = 0;
    redoStack.length = 0;

    var s1 = {
      id: nextId('src'),
      kind: 'demo',
      demoTheme: 'neon',
      name: 'Demo Scene 1 — Kinetic Neon',
      url: '',
      videoEl: null,
      imgEl: null,
      audioBuffer: null,
      peaks: null,
      width: 1080,
      height: 1920,
      duration: 3.0
    };
    var s2 = {
      id: nextId('src'),
      kind: 'demo',
      demoTheme: 'sunset',
      name: 'Demo Scene 2 — Sunset Pulse',
      url: '',
      videoEl: null,
      imgEl: null,
      audioBuffer: null,
      peaks: null,
      width: 1080,
      height: 1920,
      duration: 3.0
    };
    var s3 = {
      id: nextId('src'),
      kind: 'demo',
      demoTheme: 'cyber',
      name: 'Demo Scene 3 — Creator Finale',
      url: '',
      videoEl: null,
      imgEl: null,
      audioBuffer: null,
      peaks: null,
      width: 1080,
      height: 1920,
      duration: 3.0
    };

    mediaSources.set(s1.id, s1);
    mediaSources.set(s2.id, s2);
    mediaSources.set(s3.id, s3);

    var c1 = {
      id: nextId('clip'), sourceId: s1.id, label: s1.name, kind: 'demo', startTime: 0,
      srcStart: 0, srcEnd: 3.0, speed: 1.0, framing: 'cover', posX: 0.5, posY: 0.5, scale: 1.0,
      rotation: 0, flipH: false, flipV: false, transition: 'zoom', transDur: 0.5
    };
    var c2 = {
      id: nextId('clip'), sourceId: s2.id, label: s2.name, kind: 'demo', startTime: 3.0,
      srcStart: 0, srcEnd: 3.0, speed: 1.0, framing: 'cover', posX: 0.5, posY: 0.5, scale: 1.0,
      rotation: 0, flipH: false, flipV: false, transition: 'slide', transDur: 0.5
    };
    var c3 = {
      id: nextId('clip'), sourceId: s3.id, label: s3.name, kind: 'demo', startTime: 6.0,
      srcStart: 0, srcEnd: 3.0, speed: 1.0, framing: 'cover', posX: 0.5, posY: 0.5, scale: 1.0,
      rotation: 0, flipH: false, flipV: false, transition: 'none', transDur: 0.4
    };

    var isAr = isArabicLang();
    var ov1 = {
      id: nextId('ov'),
      kind: 'text',
      text: isAr ? 'اصنع ريلز احترافية ⚡' : 'PRO REELS STUDIO ⚡',
      font: isAr ? 'Cairo' : 'Impact',
      styleId: 'hook',
      fill1: '#ffffff',
      fill2: '#fde047',
      grad: true,
      stroke: '#0f172a',
      strokeW: 10,
      bgMode: 'none',
      bg: '#2563eb',
      shadow: true,
      anim: 'pop',
      size: 76,
      opacity: 100,
      x: 0.5,
      y: 0.28,
      scale: 1,
      rotation: -2,
      startTime: 0.15,
      endTime: 4.5
    };
    var ov2 = {
      id: nextId('ov'),
      kind: 'text',
      text: isAr ? 'مونتاج 100% بالمتصفح' : '100% LOCAL MP4 EXPORT',
      font: isAr ? 'Tajawal' : 'Montserrat',
      styleId: 'pill',
      fill1: '#ffffff',
      fill2: '#ffffff',
      grad: false,
      stroke: '#000000',
      strokeW: 0,
      bgMode: 'pill',
      bg: '#2563eb',
      shadow: false,
      anim: 'slide',
      size: 52,
      opacity: 100,
      x: 0.5,
      y: 0.68,
      scale: 1,
      rotation: 0,
      startTime: 3.1,
      endTime: 8.6
    };
    var ov3 = {
      id: nextId('ov'),
      kind: 'sticker',
      stickerId: 'st_fire',
      glyph: '🔥',
      label: isAr ? 'نار' : 'Fire',
      size: 110,
      opacity: 100,
      fill1: '#f97316',
      x: 0.8,
      y: 0.44,
      scale: 1,
      rotation: 10,
      startTime: 4.8,
      endTime: 8.8
    };

    var beatBuf = createSynthBeatBuffer();
    var vfx1 = {
      id: nextId('vfx'),
      vfxId: 'kenburns',
      label: isAr ? 'تقريب بطيء' : 'Slow Zoom',
      intensity: 75,
      startTime: 0,
      endTime: 3.0
    };
    var vfx2 = {
      id: nextId('vfx'),
      vfxId: 'neon',
      label: isAr ? 'توهج الحواف' : 'Neon Edge Glow',
      intensity: 70,
      startTime: 5.8,
      endTime: 8.8
    };
    project = {
      aspect: '9:16',
      safeZones: 'off',
      bgMode: 'solid',
      bgColor: '#050811',
      bgGradient: 'sunset',
      videoLocked: false,
      clips: [c1, c2, c3],
      overlays: [ov1, ov2, ov3],
      vfxClips: [vfx1, vfx2],
      musicClips: [{
        id: nextId('aud'),
        name: 'Demo_Beat_120BPM.wav',
        buffer: beatBuf,
        srcStart: 0,
        srcEnd: 9.0,
        offset: 0,
        rate: 1.0,
        volume: 65,
        fadeIn: 0.6,
        fadeOut: 1.2,
        peaks: extractPeaks(beatBuf, 200)
      }],
      videoVol: 100,
      videoMuted: false,
      vfx: 'none',
      vfxIntensity: 75,
      filterPreset: 'vivid',
      bright: 104,
      contrast: 112,
      sat: 120,
      sharpen: 0,
      vignette: 18
    };

    activeRecentId = 'demo_reel_session';
    selection = { track: 1, id: c1.id };
    gizmoVisible = false;
    closeDrawer();
    playhead = 0;
    tlZoom = 1;
    tlPan = 0;
    resetPreviewZoomPan();
    scissorsMode = false;
    scissorsHover = null;
    openWorkspace();
    saveCurrentProjectToRecent();
    showToast(tr('ve_demo_ok', 'Demo Reels project ready — press Play or Export MP4!'), 'ok');
  }

  /* ============================================================================
     YOUTUBE-STYLE PREVIEW QUALITY ENGINE (INTERNAL DOWNSCALING + FPS THROTTLE)
     ============================================================================ */
  function getActivePreviewShortSide() {
    if (previewQualityMode === 'auto') return autoQualityTier;
    var n = Number(previewQualityMode);
    if (n === 480 || n === 360 || n === 240 || n === 144) return n;
    return 360;
  }

  function getStageIntervalMs() {
    var q = getActivePreviewShortSide();
    if (q >= 480) return 33;  // ~30 fps
    if (q >= 360) return 42;  // ~24 fps
    if (q >= 240) return 66;  // ~15 fps
    return 100;               // ~10 fps (144p)
  }

  function shouldStartAutoAt360() {
    var videoClipCount = 0;
    for (var i = 0; i < project.clips.length; i++) {
      var cs = mediaSources.get(project.clips[i].sourceId);
      if (cs && cs.kind === 'video') videoClipCount++;
    }
    var hasVideoOv = project.overlays.some(function (o) { return o.kind === 'video'; });
    var hasVfx = (project.vfx && project.vfx !== 'none') || project.vfxClips.length > 0;
    return hasVideoOv || videoClipCount > 1 || hasVfx;
  }

  function getPreviewQualityLabel() {
    var shortSide = getActivePreviewShortSide();
    if (previewQualityMode === 'auto') {
      return tr('ve_qual_auto', 'Auto') + ' (' + shortSide + 'p)';
    }
    return shortSide + 'p';
  }

  function syncPlaybackQualUI() {
    if (el.btnPlaybackQual) {
      el.btnPlaybackQual.textContent = getPreviewQualityLabel();
    }
    el.qualOpts.forEach(function (opt) {
      var val = String(opt.dataset.veQual || '');
      var isMatch = val === previewQualityMode;
      opt.classList.toggle('is-active', isMatch);
      var chk = opt.querySelector('.ve-qual-check');
      if (chk) chk.textContent = isMatch ? '✓' : '';
    });
  }

  function setPreviewQualityMode(mode, withToast) {
    var normalized = String(mode || '360');
    if (PREVIEW_QUAL_ORDER.indexOf(normalized) === -1) normalized = '360';
    previewQualityMode = normalized;
    if (normalized === 'auto') {
      autoQualityTier = shouldStartAutoAt360() ? 360 : 480;
    }
    syncPlaybackQualUI();
    renderStage(playhead, true);
    if (withToast) {
      showToast(tr('ve_qual_switched', 'Preview quality') + ': ' + getPreviewQualityLabel(), 'ok');
    }
  }

  function cyclePreviewQuality() {
    var idx = PREVIEW_QUAL_ORDER.indexOf(previewQualityMode);
    var nextMode = PREVIEW_QUAL_ORDER[(idx + 1) % PREVIEW_QUAL_ORDER.length];
    setPreviewQualityMode(nextMode, true);
  }

  /* ============================================================================
     RENDERING PIPELINE (STAGE + EXPORT COMPOSITOR)
     ============================================================================ */
  function getTargetDims(isExport) {
    var spec = ASPECT_SPECS[project.aspect] || ASPECT_SPECS['9:16'];
    var res = el.exportRes ? el.exportRes.value : '1080p';
    var w = res === '720p' ? spec.w720 : spec.w1080;
    var h = res === '720p' ? spec.h720 : spec.h1080;
    if (!isExport) {
      var baseW = spec.w720;
      var baseH = spec.h720;
      var shortBase = Math.min(baseW, baseH);
      var targetShort = getActivePreviewShortSide();
      var scale = targetShort / Math.max(1, shortBase);
      var pw = Math.max(128, Math.round((baseW * scale) / 2) * 2);
      var ph = Math.max(128, Math.round((baseH * scale) / 2) * 2);
      return { w: pw, h: ph };
    }
    return { w: Math.floor(w / 2) * 2, h: Math.floor(h / 2) * 2 };
  }

  function drawDemoScene(ctx, src, localTime, w, h) {
    var theme = src.demoTheme || 'neon';
    var p = localTime / Math.max(1, src.duration || 3);
    var grad = ctx.createLinearGradient(0, 0, w, h);
    if (theme === 'neon') {
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.5, '#312e81');
      grad.addColorStop(1, '#0284c7');
    } else if (theme === 'sunset') {
      grad.addColorStop(0, '#3b0764');
      grad.addColorStop(0.5, '#be185d');
      grad.addColorStop(1, '#f59e0b');
    } else {
      grad.addColorStop(0, '#042f2e');
      grad.addColorStop(0.5, '#0f766e');
      grad.addColorStop(1, '#2563eb');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Animated kinetic glowing orbs & grid lines
    ctx.save();
    for (var k = 0; k < 5; k++) {
      var cx = w * (0.2 + 0.6 * ((k * 0.31 + p * 0.45) % 1));
      var cy = h * (0.2 + 0.15 * k + 0.08 * Math.sin(p * Math.PI * 2 + k));
      var rad = Math.min(w, h) * (0.16 + 0.04 * Math.cos(p * Math.PI * 2 + k));
      var rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      rg.addColorStop(0, 'rgba(255,255,255,0.28)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center subtle kinetic frame
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = Math.max(2, w * 0.004);
    var bw = w * (0.72 + 0.04 * Math.sin(p * Math.PI * 2));
    var bh = h * (0.58 + 0.03 * Math.cos(p * Math.PI * 2));
    ctx.strokeRect((w - bw) / 2, (h - bh) / 2, bw, bh);
    ctx.restore();
  }

  function drawMediaClip(ctx, clip, localSrcTime, w, h, kenScale, exportMode) {
    var src = mediaSources.get(clip.sourceId);
    if (!src) return null;

    var cx = (clip.posX !== undefined ? clip.posX : 0.5) * w;
    var cy = (clip.posY !== undefined ? clip.posY : 0.5) * h;
    var ux = clip.scaleX !== undefined ? clip.scaleX : (clip.scale !== undefined ? clip.scale : 1.0);
    var uy = clip.scaleY !== undefined ? clip.scaleY : (clip.scale !== undefined ? clip.scale : 1.0);

    ctx.save();
    ctx.translate(cx, cy);
    if (clip.rotation) ctx.rotate((clip.rotation * Math.PI) / 180);
    ctx.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);

    if (src.kind === 'demo') {
      var sx = kenScale * ux;
      var sy = kenScale * uy;
      ctx.scale(sx, sy);
      ctx.translate(-w / 2, -h / 2);
      drawDemoScene(ctx, src, localSrcTime, w, h);
      ctx.restore();
      return {
        id: clip.id,
        cx: cx,
        cy: cy,
        w: w * sx,
        h: h * sy,
        rot: ((clip.rotation || 0) * Math.PI) / 180
      };
    }

    if (src.needsRelink || (src.kind === 'video' && !src.videoEl) || (src.kind === 'image' && !src.imgEl)) {
      var ow = Math.min(w * 0.86, Math.max(260, w * 0.72));
      var oh = Math.min(h * 0.45, Math.max(150, h * 0.34));
      ctx.fillStyle = '#1e293b';
      drawRoundedRect(ctx, -ow / 2, -oh / 2, ow, oh, 18);
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.font = '800 ' + Math.round(Math.max(18, w * 0.032)) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tr('ve_relink_canvas', 'OFFLINE · RELINK MEDIA'), 0, -14);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 ' + Math.round(Math.max(13, w * 0.022)) + 'px sans-serif';
      ctx.fillText(String(src.name || clip.label || 'video').slice(0, 28), 0, 18);
      ctx.restore();
      return { id: clip.id, cx: cx, cy: cy, w: ow * ux, h: oh * uy, rot: ((clip.rotation || 0) * Math.PI) / 180 };
    }

    var mediaEl = src.kind === 'video' ? getDrawableVideoEl(src, exportMode) : src.imgEl;
    if (!mediaEl) { ctx.restore(); return null; }

    var drawable = mediaEl;
    var mw = 0;
    var mh = 0;
    if (!exportMode && src.kind === 'video') {
      if (mediaEl.seeking || mediaEl.readyState < 2) {
        scheduleSeekRepaint(mediaEl);
        if (src.lastFrameCanvas && src.lastFrameCanvas.width > 0 && src.lastFrameCanvas.height > 0) {
          drawable = src.lastFrameCanvas;
          mw = src.lastFrameCanvas.width;
          mh = src.lastFrameCanvas.height;
        } else {
          ctx.restore();
          return null;
        }
      } else {
        mw = mediaEl.videoWidth || src.width;
        mh = mediaEl.videoHeight || src.height;
        captureSourceLastFrame(src, mediaEl);
      }
    } else {
      mw = src.kind === 'video' ? (mediaEl.videoWidth || src.width) : (mediaEl.naturalWidth || src.width);
      mh = src.kind === 'video' ? (mediaEl.videoHeight || src.height) : (mediaEl.naturalHeight || src.height);
    }
    if (!mw || !mh) { ctx.restore(); return null; }

    var rotSwap = Math.abs(Math.round(clip.rotation || 0) % 180) === 90;
    var availW = rotSwap ? h : w;
    var availH = rotSwap ? w : h;
    var baseScale;
    if (clip.framing === 'contain') {
      baseScale = Math.min(availW / mw, availH / mh);
    } else if (clip.framing === 'zoom') {
      baseScale = Math.max(availW / mw, availH / mh) * 1.25;
    } else {
      baseScale = Math.max(availW / mw, availH / mh);
    }
    var dw = mw * baseScale * kenScale * ux;
    var dh = mh * baseScale * kenScale * uy;
    ctx.drawImage(drawable, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    return {
      id: clip.id,
      cx: cx,
      cy: cy,
      w: rotSwap ? dh : dw,
      h: rotSwap ? dw : dh,
      rot: ((clip.rotation || 0) * Math.PI) / 180
    };
  }

  function buildCanvasFilterString(vfxBlurPx) {
    var preset = COLOR_PRESETS.find(function (p) { return p.id === project.filterPreset; }) || COLOR_PRESETS[0];
    var bright = Math.round((project.bright / 100) * preset.bright);
    var contrast = Math.round((project.contrast / 100) * preset.contrast);
    var sat = Math.round((project.sat / 100) * preset.sat);
    if (bright === 100 && contrast === 100 && sat === 100 && preset.sep === 0 && preset.hue === 0 && !(vfxBlurPx > 0)) {
      return 'none';
    }
    var parts = [
      'brightness(' + bright + '%)',
      'contrast(' + contrast + '%)',
      'saturate(' + sat + '%)'
    ];
    if (preset.sep > 0) parts.push('sepia(' + preset.sep + '%)');
    if (preset.hue !== 0) parts.push('hue-rotate(' + preset.hue + 'deg)');
    if (vfxBlurPx > 0) parts.push('blur(' + vfxBlurPx.toFixed(1) + 'px)');
    return parts.join(' ');
  }

  function applySharpenPass(ctx, w, h, amount) {
    if (amount <= 0) return;
    if (scratchCanvasB.width !== w || scratchCanvasB.height !== h) {
      scratchCanvasB.width = w;
      scratchCanvasB.height = h;
    }
    var bctx = scratchCanvasB.getContext('2d');
    bctx.clearRect(0, 0, w, h);
    bctx.filter = 'contrast(' + Math.round(100 + amount * 0.45) + '%)';
    bctx.drawImage(ctx.canvas, 0, 0, w, h);
    bctx.filter = 'none';
    ctx.save();
    ctx.globalAlpha = Math.min(0.42, (amount / 100) * 0.42);
    ctx.drawImage(scratchCanvasB, 0, 0, w, h);
    ctx.restore();
  }

  function drawCanvasBackground(ctx, t, w, h, activeClip, options) {
    var exportMode = !!(options && options.exportMode);
    var mode = project.bgMode || 'solid';
    if (mode === 'gradient') {
      var stops = BG_GRADIENTS[project.bgGradient] || BG_GRADIENTS.sunset;
      var grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, stops[0]);
      grad.addColorStop(1, stops[1]);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      return;
    }
    if (mode === 'blur') {
      ctx.fillStyle = '#050811';
      ctx.fillRect(0, 0, w, h);
      var blurSrc = null;
      if (activeClip && activeClip.sourceId) {
        var cs = mediaSources.get(activeClip.sourceId);
        if (cs && !cs.needsRelink) blurSrc = cs;
      }
      if (!blurSrc) {
        for (var i = project.overlays.length - 1; i >= 0; i--) {
          var ov = project.overlays[i];
          if (t < ov.startTime || t > ov.endTime) continue;
          if ((ov.kind === 'image' || ov.kind === 'video') && ov.sourceId) {
            var os = mediaSources.get(ov.sourceId);
            if (os && !os.needsRelink && (os.imgEl || os.videoEl)) {
              blurSrc = os;
              break;
            }
          }
        }
      }
      if (blurSrc) {
        if (blurSrc.kind === 'demo') {
          var dg = ctx.createLinearGradient(0, 0, w, h);
          dg.addColorStop(0, '#1e1b4b');
          dg.addColorStop(1, '#0f172a');
          ctx.fillStyle = dg;
          ctx.fillRect(0, 0, w, h);
          return;
        }
        var mediaEl = blurSrc.kind === 'video' ? getDrawableVideoEl(blurSrc, exportMode) : blurSrc.imgEl;
        var bgDrawable = mediaEl;
        var bgUsingCache = false;
        if (!exportMode && blurSrc.kind === 'video') {
          if (!mediaEl || mediaEl.seeking || mediaEl.readyState < 2) {
            if (mediaEl) scheduleSeekRepaint(mediaEl);
            if (blurSrc.lastFrameCanvas && blurSrc.lastFrameCanvas.width > 0 && blurSrc.lastFrameCanvas.height > 0) {
              bgDrawable = blurSrc.lastFrameCanvas;
              bgUsingCache = true;
            } else {
              bgDrawable = null;
            }
          } else {
            captureSourceLastFrame(blurSrc, mediaEl);
          }
        }
        if (bgDrawable) {
          var mw = bgUsingCache ? bgDrawable.width : (blurSrc.kind === 'video' ? (mediaEl.videoWidth || blurSrc.width) : (mediaEl.naturalWidth || blurSrc.width));
          var mh = bgUsingCache ? bgDrawable.height : (blurSrc.kind === 'video' ? (mediaEl.videoHeight || blurSrc.height) : (mediaEl.naturalHeight || blurSrc.height));
          if (mw > 0 && mh > 0) {
            if (!exportMode && getActivePreviewShortSide() <= 240) {
              var tinyW = Math.max(16, Math.round(w / 8));
              var tinyH = Math.max(16, Math.round(h / 8));
              if (scratchCanvasB.width !== tinyW || scratchCanvasB.height !== tinyH) {
                scratchCanvasB.width = tinyW;
                scratchCanvasB.height = tinyH;
              }
              var tbCtx = scratchCanvasB.getContext('2d');
              tbCtx.clearRect(0, 0, tinyW, tinyH);
              var tsc = Math.max(tinyW / mw, tinyH / mh) * 1.14;
              var tbw = mw * tsc;
              var tbh = mh * tsc;
              tbCtx.imageSmoothingEnabled = true;
              tbCtx.imageSmoothingQuality = 'low';
              tbCtx.drawImage(bgDrawable, (tinyW - tbw) / 2, (tinyH - tbh) / 2, tbw, tbh);
              ctx.save();
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'medium';
              ctx.drawImage(scratchCanvasB, 0, 0, tinyW, tinyH, 0, 0, w, h);
              ctx.restore();
              ctx.fillStyle = 'rgba(5, 8, 17, 0.28)';
              ctx.fillRect(0, 0, w, h);
              return;
            }
            var sc = Math.max(w / mw, h / mh) * 1.14;
            var bw = mw * sc;
            var bh = mh * sc;
            ctx.save();
            ctx.filter = 'blur(28px) saturate(115%)';
            ctx.drawImage(bgDrawable, (w - bw) / 2, (h - bh) / 2, bw, bh);
            ctx.filter = 'none';
            ctx.restore();
            ctx.fillStyle = 'rgba(5, 8, 17, 0.28)';
            ctx.fillRect(0, 0, w, h);
            return;
          }
        }
      }
      ctx.fillStyle = project.bgColor || '#050811';
      ctx.fillRect(0, 0, w, h);
      return;
    }
    ctx.fillStyle = project.bgColor || '#050811';
    ctx.fillRect(0, 0, w, h);
  }

  function pauseInactiveSourceVideos(activeSourceIds) {
    mediaSources.forEach(function (src) {
      if (src.kind === 'video' && (!activeSourceIds || !activeSourceIds.has(src.id))) {
        if (src.videoEl) {
          src.videoEl._veActiveClipId = '';
          src.videoEl._veActiveOvId = '';
          if (!src.videoEl.paused) {
            try { src.videoEl.pause(); src.videoEl.muted = true; } catch (_e) {}
          }
        }
        if (src.proxyVideoEl) {
          src.proxyVideoEl._veActiveClipId = '';
          src.proxyVideoEl._veActiveOvId = '';
          if (!src.proxyVideoEl.paused) {
            try { src.proxyVideoEl.pause(); src.proxyVideoEl.muted = true; } catch (_e) {}
          }
        }
      }
    });
  }

  function scheduleSeekRepaint(vid) {
    if (!vid || isExporting || vid._veSeekRepaintPending) return;
    vid._veSeekRepaintPending = true;
    var done = false;
    var onReady = function () {
      if (done) return;
      done = true;
      vid._veSeekRepaintPending = false;
      vid.removeEventListener('seeked', onReady);
      vid.removeEventListener('canplay', onReady);
      vid.removeEventListener('loadeddata', onReady);
      clearTimeout(tmo);
      if (!isExporting && !isPlaying) renderStage(playhead, false);
    };
    var tmo = setTimeout(onReady, 2000);
    vid.addEventListener('seeked', onReady, { once: true });
    vid.addEventListener('canplay', onReady, { once: true });
    vid.addEventListener('loadeddata', onReady, { once: true });
  }

  function syncPreviewVideoElement(clip, targetSrcTime, syncOpts) {
    var src = mediaSources.get(clip.sourceId);
    if (!src || src.kind !== 'video' || !src.videoEl) return;
    var v = getDrawableVideoEl(src, false);
    if (!v) return;
    if (src.proxyVideoEl && v === src.proxyVideoEl && src.videoEl && !src.videoEl.paused) {
      try { src.videoEl.pause(); src.videoEl.muted = true; } catch (_e) {}
    }
    v.playsInline = true;
    var useNativeAudio = (v === src.videoEl) && !clip.audioSeparated && !src.audioBuffer && !project.videoMuted && project.videoVol > 0;
    var clampedTarget = Math.max(0, Math.min(src.duration || 5, targetSrcTime));

    if (isPlaying) {
      v.playbackRate = Math.max(0.25, Math.min(3.0, clip.speed || 1));
      v.muted = !useNativeAudio;
      if (useNativeAudio) {
        v.volume = Math.max(0, Math.min(1, project.videoVol / 100));
        activeVideoAudioEl = v;
      }
      var nowTs = performance.now();
      var drift = Math.abs(v.currentTime - clampedTarget);
      var clipChanged = v._veActiveClipId !== clip.id;
      var forceSeek = !!(syncOpts && syncOpts.forceSeek);
      var cooldownOk = (nowTs - (v._veLastHardSeekTs || 0)) >= 650;

      if (forceSeek) {
        if ((drift > 0.08 && !v.seeking) || drift > 0.25) {
          try { v.currentTime = clampedTarget; } catch (_e) {}
          v._veLastHardSeekTs = nowTs;
        }
      } else if (clipChanged && drift > 0.15 && !v.seeking && cooldownOk) {
        try { v.currentTime = clampedTarget; } catch (_e) {}
        v._veLastHardSeekTs = nowTs;
      } else if (drift > 1.4 && !v.seeking && cooldownOk) {
        try { v.currentTime = clampedTarget; } catch (_e) {}
        v._veLastHardSeekTs = nowTs;
      }
      v._veActiveClipId = clip.id;

      if (v.paused && (v.readyState >= 2 || (syncOpts && syncOpts.startPlaying))) {
        try { v.play().catch(function () {}); } catch (_e) {}
      }
    } else {
      v._veActiveClipId = clip.id;
      if (Math.abs(v.currentTime - clampedTarget) > 0.03) {
        scheduleSeekRepaint(v);
        try { v.currentTime = clampedTarget; } catch (_e) {}
        v._veLastHardSeekTs = performance.now();
      }
      if (!v.paused) {
        try { v.pause(); v.muted = true; } catch (_e) {}
      }
    }
  }

  function syncOverlayVideoElement(ov, src, targetSrcTime, syncOpts) {
    if (!src || src.kind !== 'video' || !src.videoEl) return;
    var v = getDrawableVideoEl(src, false);
    if (!v) return;
    if (src.proxyVideoEl && v === src.proxyVideoEl && src.videoEl && !src.videoEl.paused) {
      try { src.videoEl.pause(); src.videoEl.muted = true; } catch (_e) {}
    }
    v.playsInline = true;
    var clampedTarget = Math.max(0, Math.min(src.duration || 5, targetSrcTime));
    v.muted = true;
    if (isPlaying) {
      v.playbackRate = 1.0;
      var nowTs = performance.now();
      var drift = Math.abs(v.currentTime - clampedTarget);
      var ovChanged = v._veActiveOvId !== ov.id;
      var forceSeek = !!(syncOpts && syncOpts.forceSeek);
      var cooldownOk = (nowTs - (v._veLastHardSeekTs || 0)) >= 650;

      if (forceSeek) {
        if ((drift > 0.08 && !v.seeking) || drift > 0.25) {
          try { v.currentTime = clampedTarget; } catch (_e) {}
          v._veLastHardSeekTs = nowTs;
        }
      } else if (ovChanged && drift > 0.15 && !v.seeking && cooldownOk) {
        try { v.currentTime = clampedTarget; } catch (_e) {}
        v._veLastHardSeekTs = nowTs;
      } else if (drift > 1.4 && !v.seeking && cooldownOk) {
        try { v.currentTime = clampedTarget; } catch (_e) {}
        v._veLastHardSeekTs = nowTs;
      }
      v._veActiveOvId = ov.id;

      if (v.paused && (v.readyState >= 2 || (syncOpts && syncOpts.startPlaying))) {
        try { v.play().catch(function () {}); } catch (_e) {}
      }
    } else {
      v._veActiveOvId = ov.id;
      if (Math.abs(v.currentTime - clampedTarget) > 0.03) {
        scheduleSeekRepaint(v);
        try { v.currentTime = clampedTarget; } catch (_e) {}
        v._veLastHardSeekTs = performance.now();
      }
      if (!v.paused) {
        try { v.pause(); } catch (_e) {}
      }
    }
  }

  function syncActiveVideosForTimestamp(t, syncOpts) {
    var layout = getClipLayout();
    var activeVids = new Set();
    var primaryIdx = -1;
    for (var i = 0; i < layout.length; i++) {
      var li = layout[i];
      if (t >= li.start && t <= li.end) {
        primaryIdx = i;
        break;
      }
    }
    if (primaryIdx >= 0) {
      var curItem = layout[primaryIdx];
      var nextItem = layout[primaryIdx + 1] || null;
      var curClip = curItem.clip;
      var curLocal = curClip.srcStart + (t - curItem.start) * (curClip.speed || 1);
      activeVids.add(curClip.sourceId);
      syncPreviewVideoElement(curClip, curLocal, syncOpts);

      var isAdjacentNext = !!(nextItem && Math.abs(nextItem.start - curItem.end) < 0.08);
      var transType = (isAdjacentNext && curClip.transition) ? curClip.transition : 'none';
      var maxTDur = isAdjacentNext ? Math.min(curClip.transDur || 0.4, curItem.duration * 0.45, nextItem.duration * 0.45) : 0;
      var inTransition = transType !== 'none' && isAdjacentNext && maxTDur >= 0.12 && t >= (curItem.end - maxTDur);
      if (inTransition) {
        var nxtClip = nextItem.clip;
        activeVids.add(nxtClip.sourceId);
        if (nxtClip.sourceId !== curClip.sourceId) {
          var nxtLocal = nxtClip.srcStart + (t - (curItem.end - maxTDur)) * (nxtClip.speed || 1);
          syncPreviewVideoElement(nxtClip, nxtLocal, syncOpts);
        }
      }
    }
    for (var oi = 0; oi < project.overlays.length; oi++) {
      var ov = project.overlays[oi];
      if (t < ov.startTime || t > ov.endTime) continue;
      if (ov.kind === 'video' && ov.sourceId) {
        var osrc = mediaSources.get(ov.sourceId);
        if (osrc && osrc.kind === 'video') {
          activeVids.add(osrc.id);
          var oSrcT = (ov.srcStart || 0) + ((t - ov.startTime) % Math.max(0.25, osrc.duration || 5));
          syncOverlayVideoElement(ov, osrc, oSrcT, syncOpts);
        }
      }
    }
    pauseInactiveSourceVideos(activeVids);
    return activeVids;
  }

  function renderCompositeFrame(ctx, t, w, h, options) {
    var opts = options || {};
    var exportMode = !!opts.exportMode;
    var pShort = !exportMode ? getActivePreviewShortSide() : 1080;
    ctx.imageSmoothingEnabled = exportMode ? true : (pShort >= 360);
    ctx.imageSmoothingQuality = exportMode ? 'high' : (pShort <= 240 ? 'low' : 'medium');

    var layout = getClipLayout();

    // Identify clip covering timestamp t (supports empty gaps on Track 1!)
    var primaryIdx = -1;
    for (var i = 0; i < layout.length; i++) {
      var li = layout[i];
      if (t >= li.start && t <= li.end) {
        primaryIdx = i;
        break;
      }
    }
    var primaryClip = primaryIdx >= 0 ? layout[primaryIdx].clip : null;

    var activeVids = !exportMode ? syncActiveVideosForTimestamp(t, opts.syncOpts) : new Set();

    ctx.clearRect(0, 0, w, h);
    drawCanvasBackground(ctx, t, w, h, primaryClip, opts);

    if (!exportMode) {
      currentClipBox = null;
      currentOverlayBox = null;
      lastDrawnClipBox = null;
      lastDrawnOverlayBoxes = [];
    }

    var effVfx = getEffectiveVfxAt(t);
    var vfx = effVfx.vfxId;
    var vfxInt = effVfx.intensity;
    var totalDur = Math.max(0.5, getTotalDuration());
    var kenScale = vfx === 'kenburns' ? (1 + (0.18 * vfxInt) * (t / totalDur)) : 1;

    if (primaryIdx >= 0) {
      var curItem = layout[primaryIdx];
      var nextItem = layout[primaryIdx + 1] || null;
      var curClip = curItem.clip;
      var curLocal = curClip.srcStart + (t - curItem.start) * (curClip.speed || 1);
      activeVids.add(curClip.sourceId);

      var shakeX = 0, shakeY = 0, shakeRot = 0;
      if (vfx === 'shake') {
        var amp = w * 0.018 * vfxInt;
        shakeX = Math.sin(t * 27) * amp + Math.cos(t * 17) * amp * 0.5;
        shakeY = Math.cos(t * 23) * amp + Math.sin(t * 19) * amp * 0.5;
        shakeRot = Math.sin(t * 15) * 0.018 * vfxInt;
      }
      var blurPx = vfx === 'blur' ? Math.max(1.2, w * 0.0055 * vfxInt) : 0;
      var filterStr = buildCanvasFilterString(blurPx);

      var isAdjacentNext = !!(nextItem && Math.abs(nextItem.start - curItem.end) < 0.08);
      var transType = (isAdjacentNext && curClip.transition) ? curClip.transition : 'none';
      var maxTDur = isAdjacentNext ? Math.min(curClip.transDur || 0.4, curItem.duration * 0.45, nextItem.duration * 0.45) : 0;
      var inTransition = transType !== 'none' && isAdjacentNext && maxTDur >= 0.12 && t >= (curItem.end - maxTDur);
      var needsScratch = inTransition || vfx !== 'none' || filterStr !== 'none';
      var drawnCurBox = null;

      if (!needsScratch) {
        drawnCurBox = drawMediaClip(ctx, curClip, curLocal, w, h, kenScale, exportMode);
      } else {
        if (scratchCanvasA.width !== w || scratchCanvasA.height !== h) {
          scratchCanvasA.width = w;
          scratchCanvasA.height = h;
        }
        var actx = scratchCanvasA.getContext('2d');
        actx.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
        actx.imageSmoothingQuality = ctx.imageSmoothingQuality;
        actx.clearRect(0, 0, w, h);

        if (inTransition) {
          var p = Math.max(0, Math.min(1, (t - (curItem.end - maxTDur)) / maxTDur));
          var nxtClip = nextItem.clip;
          var nxtLocal = nxtClip.srcStart + (t - (curItem.end - maxTDur)) * (nxtClip.speed || 1);
          activeVids.add(nxtClip.sourceId);

          if (transType === 'dissolve') {
            drawnCurBox = drawMediaClip(actx, curClip, curLocal, w, h, kenScale, exportMode);
            actx.save();
            actx.globalAlpha = p;
            drawMediaClip(actx, nxtClip, nxtLocal, w, h, kenScale, exportMode);
            actx.restore();
          } else if (transType === 'slide') {
            actx.save();
            actx.translate(-p * w, 0);
            drawnCurBox = drawMediaClip(actx, curClip, curLocal, w, h, kenScale, exportMode);
            actx.restore();
            actx.save();
            actx.translate((1 - p) * w, 0);
            drawMediaClip(actx, nxtClip, nxtLocal, w, h, kenScale, exportMode);
            actx.restore();
          } else if (transType === 'zoom') {
            actx.save();
            actx.translate(w / 2, h / 2);
            actx.scale(1 + p * 0.35, 1 + p * 0.35);
            actx.translate(-w / 2, -h / 2);
            actx.globalAlpha = 1 - p;
            drawnCurBox = drawMediaClip(actx, curClip, curLocal, w, h, kenScale, exportMode);
            actx.restore();
            actx.save();
            actx.globalAlpha = p;
            drawMediaClip(actx, nxtClip, nxtLocal, w, h, kenScale * (1.2 - 0.2 * p), exportMode);
            actx.restore();
          } else if (transType === 'flash') {
            if (p < 0.5) drawnCurBox = drawMediaClip(actx, curClip, curLocal, w, h, kenScale, exportMode);
            else drawMediaClip(actx, nxtClip, nxtLocal, w, h, kenScale, exportMode);
            var flashAlpha = 1 - Math.abs(p - 0.5) * 2;
            actx.fillStyle = 'rgba(255,255,255,' + flashAlpha.toFixed(3) + ')';
            actx.fillRect(0, 0, w, h);
          } else if (transType === 'wipe') {
            drawnCurBox = drawMediaClip(actx, curClip, curLocal, w, h, kenScale, exportMode);
            actx.save();
            actx.beginPath();
            actx.rect(0, 0, w * p, h);
            actx.clip();
            drawMediaClip(actx, nxtClip, nxtLocal, w, h, kenScale, exportMode);
            actx.restore();
          }
        } else {
          drawnCurBox = drawMediaClip(actx, curClip, curLocal, w, h, kenScale, exportMode);
        }

        // Draw filtered/VFX video frame onto destination ctx
        ctx.save();
        ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
        if (shakeRot) ctx.rotate(shakeRot);
        if (vfx === 'shake') ctx.scale(1 + 0.05 * vfxInt, 1 + 0.05 * vfxInt);
        ctx.translate(-w / 2, -h / 2);
        if (filterStr !== 'none') ctx.filter = filterStr;
        ctx.drawImage(scratchCanvasA, 0, 0, w, h);
        ctx.filter = 'none';
        ctx.restore();
      }

      if (!exportMode && drawnCurBox) {
        lastDrawnClipBox = drawnCurBox;
      }
      if (!exportMode && !opts.hideHandles && !project.videoLocked && gizmoVisible && selection.track === 1 && selection.id === curClip.id && drawnCurBox) {
        currentClipBox = drawnCurBox;
      }

      if (vfx === 'glitch') {
        var bandCount = 5;
        for (var g = 0; g < bandCount; g++) {
          var gy = ((Math.sin(t * 19 + g * 2.7) * 0.5 + 0.5) * 0.85) * h;
          var gh = h * (0.018 + 0.02 * ((g % 3) / 2));
          var gxShift = Math.sin(t * 43 + g * 5.1) * (w * 0.045 * vfxInt);
          ctx.drawImage(scratchCanvasA, 0, gy, w, gh, gxShift, gy, w, gh);
        }
        ctx.save();
        ctx.fillStyle = 'rgba(236, 72, 153, ' + (0.12 * vfxInt).toFixed(3) + ')';
        ctx.fillRect(w * 0.008 * vfxInt, 0, w, h);
        ctx.fillStyle = 'rgba(34, 211, 238, ' + (0.12 * vfxInt).toFixed(3) + ')';
        ctx.fillRect(-w * 0.008 * vfxInt, 0, w, h);
        ctx.restore();
      }

      if (vfx === 'flash') {
        var beatPulse = Math.pow(Math.max(0, 1 - ((t * 2) % 1) * 3.5), 2);
        if (beatPulse > 0.02) {
          ctx.fillStyle = 'rgba(255,255,255,' + (beatPulse * 0.44 * vfxInt).toFixed(3) + ')';
          ctx.fillRect(0, 0, w, h);
        }
      }

      if (vfx === 'neon') {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, ' + (0.72 * vfxInt).toFixed(3) + ')';
        ctx.lineWidth = Math.max(6, w * 0.014 * vfxInt);
        ctx.shadowColor = '#a855f7';
        ctx.shadowBlur = Math.max(18, w * 0.036 * vfxInt);
        ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
        ctx.restore();
      }

      if (project.sharpen > 0 && (exportMode || pShort > 240)) {
        applySharpenPass(ctx, w, h, project.sharpen);
      }

      var preset = COLOR_PRESETS.find(function (p) { return p.id === project.filterPreset; }) || COLOR_PRESETS[0];
      var vigAmt = Math.min(100, (project.vignette || 0) + (preset.vig || 0) + (vfx === 'vignettepulse' ? ((28 + 28 * Math.sin(t * 4.5)) * vfxInt) : 0));
      if (vigAmt > 1) {
        var vr = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.72);
        vr.addColorStop(0, 'rgba(0,0,0,0)');
        vr.addColorStop(1, 'rgba(0,0,0,' + Math.min(0.82, (vigAmt / 100) * 0.78).toFixed(3) + ')');
        ctx.fillStyle = vr;
        ctx.fillRect(0, 0, w, h);
      }
    }

    // Track 2 Overlays (Text, Stickers, Shapes, PiP Images & PiP Videos above Track 1)
    for (var oi = 0; oi < project.overlays.length; oi++) {
      var ov = project.overlays[oi];
      if (t < ov.startTime || t > ov.endTime) continue;
      if (ov.kind === 'video' && ov.sourceId) {
        activeVids.add(ov.sourceId);
      }
      var box = drawOverlayItem(ctx, ov, t, w, h, opts);
      if (!exportMode && box) {
        lastDrawnOverlayBoxes.push({ id: ov.id, box: box });
      }
      if (!exportMode && !opts.hideHandles && gizmoVisible && selection.track === 2 && selection.id === ov.id && box) {
        currentOverlayBox = box;
      }
    }

    // Center alignment snap guides while dragging on canvas
    if (!opts.exportMode && !opts.hideHandles && stageDrag && stageDrag.mode === 'move') {
      if (stageDrag.snapGuideX || stageDrag.snapGuideY) {
        ctx.save();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = Math.max(2, w * 0.003);
        ctx.setLineDash([8, 6]);
        if (stageDrag.snapGuideX) {
          ctx.beginPath();
          ctx.moveTo(w / 2, 0);
          ctx.lineTo(w / 2, h);
          ctx.stroke();
        }
        if (stageDrag.snapGuideY) {
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // Draw interactive on-canvas 8-handle + rotate selection gizmo ONLY when user actively selects an element & not playing
    if (!opts.exportMode && !opts.hideHandles && !isPlaying && gizmoVisible) {
      if (currentOverlayBox) {
        drawOverlayGizmo(ctx, currentOverlayBox, { canvasW: w, canvasH: h, isTrack1Clip: false });
      } else if (!project.videoLocked && currentClipBox && selection.track === 1) {
        drawOverlayGizmo(ctx, currentClipBox, { canvasW: w, canvasH: h, isTrack1Clip: true });
      }
    }

    // Preview-Only Platform Safe Zones Overlay (TikTok / Reels / Shorts HUD guide)
    var szMode = normalizeSafeZonesMode(project.safeZones);
    if (!opts.exportMode && !opts.hideHandles && szMode !== 'off') {
      drawSafeZonesOverlay(ctx, w, h, szMode);
    }
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawOverlayItem(ctx, ov, t, w, h, options) {
    var exportMode = !!(options && options.exportMode);
    var dur = Math.max(0.2, ov.endTime - ov.startTime);
    var localT = t - ov.startTime;
    var exitT = ov.endTime - t;
    var animDur = Math.min(0.32, dur * 0.35);
    var inAnim = ov.animIn || ov.anim || 'none';
    var outAnim = ov.animOut || 'none';
    var animAlpha = 1;
    var animScale = 1;
    var animOffsetY = 0;
    var charsRatio = 1;

    if (inAnim === 'fade') {
      if (localT < animDur) animAlpha *= Math.max(0, localT / animDur);
    } else if (inAnim === 'pop') {
      if (localT < animDur) {
        var u = Math.max(0, localT / animDur);
        animScale *= 0.4 + 0.7 * Math.sin(u * Math.PI * 0.68);
        animAlpha *= Math.min(1, u * 1.5);
      }
    } else if (inAnim === 'bounce') {
      if (localT < animDur) {
        var b = Math.max(0, localT / animDur);
        animScale *= 1 + Math.sin(b * Math.PI * 2.5) * 0.25 * (1 - b);
      }
    } else if (inAnim === 'slide') {
      if (localT < animDur) {
        var s = 1 - Math.max(0, localT / animDur);
        animOffsetY += h * 0.06 * s * s;
        animAlpha *= Math.max(0, localT / animDur);
      }
    } else if (inAnim === 'typewriter') {
      charsRatio = Math.min(1, Math.max(0.08, localT / Math.min(1.1, dur * 0.65)));
    }

    if (outAnim === 'fade') {
      if (exitT < animDur) animAlpha *= Math.max(0, exitT / animDur);
    } else if (outAnim === 'pop') {
      if (exitT < animDur) {
        var ue = Math.max(0, exitT / animDur);
        animScale *= 0.4 + 0.6 * ue;
        animAlpha *= Math.min(1, ue * 1.4);
      }
    } else if (outAnim === 'slide') {
      if (exitT < animDur) {
        var se = 1 - Math.max(0, exitT / animDur);
        animOffsetY += h * 0.06 * se * se;
        animAlpha *= Math.max(0, exitT / animDur);
      }
    }

    var scaleFactor = w / 720;
    var cx = ov.x * w;
    var cy = ov.y * h + animOffsetY;
    var sx = (ov.scaleX !== undefined ? ov.scaleX : (ov.scale || 1)) * animScale;
    var sy = (ov.scaleY !== undefined ? ov.scaleY : (ov.scale || 1)) * animScale;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, ((ov.opacity !== undefined ? ov.opacity : 100) / 100) * animAlpha));
    if (ov.blendMode && ov.blendMode !== 'source-over') {
      ctx.globalCompositeOperation = ov.blendMode;
    }
    ctx.translate(cx, cy);
    ctx.rotate(((ov.rotation || 0) * Math.PI) / 180);
    ctx.scale(sx, sy);

    var boxW = 120 * scaleFactor;
    var boxH = 80 * scaleFactor;

    if (ov.kind === 'text') {
      var fontPx = Math.round((ov.size || 68) * scaleFactor);
      var rawText = String(ov.text || '');
      var displayText = charsRatio < 1 ? rawText.slice(0, Math.max(1, Math.floor(rawText.length * charsRatio))) : rawText;
      ctx.font = '800 ' + fontPx + 'px "' + (ov.font || 'Cairo') + '", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      var isRtl = /[\u0600-\u06FF]/.test(displayText);
      if (ctx.direction !== undefined) ctx.direction = isRtl ? 'rtl' : 'ltr';

      var lines = displayText.split('\n');
      var lineH = fontPx * 1.24;
      var maxLineW = 40;
      for (var li = 0; li < lines.length; li++) {
        maxLineW = Math.max(maxLineW, ctx.measureText(lines[li] || ' ').width);
      }
      var padX = fontPx * 0.5;
      var padY = fontPx * 0.28;
      boxW = maxLineW + padX * 2;
      boxH = lines.length * lineH + padY * 2;

      if (ov.bgMode === 'pill') {
        ctx.fillStyle = ov.bg || '#2563eb';
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, boxH / 2);
        ctx.fill();
      } else if (ov.bgMode === 'slant') {
        ctx.save();
        ctx.transform(1, 0, -0.18, 1, 0, 0);
        ctx.fillStyle = ov.bg || '#dc2626';
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 8 * scaleFactor);
        ctx.fill();
        ctx.restore();
      } else if (ov.bgMode === 'soft') {
        ctx.save();
        ctx.globalAlpha *= 0.72;
        ctx.fillStyle = ov.bg || '#0f172a';
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 12 * scaleFactor);
        ctx.fill();
        ctx.restore();
      }

      var fillStyle = ov.fill1 || '#ffffff';
      if (ov.grad && ov.fill2 && ov.fill2 !== ov.fill1) {
        var tg = ctx.createLinearGradient(0, -boxH / 2, 0, boxH / 2);
        tg.addColorStop(0, ov.fill1);
        tg.addColorStop(1, ov.fill2);
        fillStyle = tg;
      }

      for (var idx = 0; idx < lines.length; idx++) {
        var ly = (idx - (lines.length - 1) / 2) * lineH;
        if (ov.glow) {
          ctx.save();
          ctx.shadowColor = ov.glow;
          ctx.shadowBlur = fontPx * 0.45;
          ctx.fillStyle = fillStyle;
          ctx.fillText(lines[idx], 0, ly);
          ctx.restore();
        }
        if (ov.shadow3d) {
          ctx.fillStyle = '#0f172a';
          ctx.fillText(lines[idx], fontPx * 0.08, ly + fontPx * 0.09);
        } else if (ov.shadow) {
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.65)';
          ctx.shadowBlur = fontPx * 0.22;
          ctx.shadowOffsetY = fontPx * 0.08;
        }
        if ((ov.strokeW || 0) > 0) {
          ctx.lineJoin = 'round';
          ctx.lineWidth = Math.max(2, (ov.strokeW * fontPx) / 68);
          ctx.strokeStyle = ov.stroke || '#000000';
          ctx.strokeText(lines[idx], 0, ly);
        }
        ctx.fillStyle = fillStyle;
        ctx.fillText(lines[idx], 0, ly);
        if (ov.shadow && !ov.shadow3d) ctx.restore();
      }
    } else if (ov.kind === 'shape') {
      var sz = (ov.size || 130) * scaleFactor;
      var col = ov.fill1 || '#ef4444';
      var stk = ov.stroke || '#ffffff';
      ctx.strokeStyle = stk;
      ctx.fillStyle = col;
      ctx.lineWidth = Math.max(4, sz * 0.06);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (ov.stickerId === 'arrow_straight') {
        boxW = sz * 1.3; boxH = sz * 0.7;
        ctx.beginPath();
        ctx.moveTo(-sz * 0.55, 0);
        ctx.lineTo(sz * 0.3, 0);
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(8, sz * 0.14);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(sz * 0.55, 0);
        ctx.lineTo(sz * 0.14, -sz * 0.28);
        ctx.lineTo(sz * 0.14, sz * 0.28);
        ctx.closePath();
        ctx.fill();
      } else if (ov.stickerId === 'arrow_curved') {
        boxW = sz * 1.2; boxH = sz * 1.0;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(7, sz * 0.12);
        ctx.beginPath();
        ctx.moveTo(-sz * 0.45, -sz * 0.35);
        ctx.quadraticCurveTo(sz * 0.35, -sz * 0.35, sz * 0.35, sz * 0.35);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(sz * 0.35, sz * 0.48);
        ctx.lineTo(sz * 0.15, sz * 0.15);
        ctx.lineTo(sz * 0.55, sz * 0.15);
        ctx.closePath();
        ctx.fill();
      } else if (ov.stickerId === 'focus_circle') {
        boxW = sz * 1.1; boxH = sz * 1.1;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(6, sz * 0.1);
        ctx.beginPath();
        ctx.arc(0, 0, sz * 0.46, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ov.stickerId === 'highlight_box') {
        boxW = sz * 1.5; boxH = sz * 0.85;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(6, sz * 0.09);
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 12 * scaleFactor);
        ctx.stroke();
      } else if (ov.stickerId === 'speech_bubble') {
        boxW = sz * 1.4; boxH = sz * 0.95;
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH * 0.82, 18 * scaleFactor);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-boxW * 0.2, boxH * 0.3);
        ctx.lineTo(-boxW * 0.32, boxH * 0.5);
        ctx.lineTo(-boxW * 0.02, boxH * 0.3);
        ctx.closePath();
        ctx.fill();
      } else if (ov.stickerId === 'promo_badge') {
        boxW = sz * 1.45; boxH = sz * 0.65;
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, boxH / 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 ' + Math.round(sz * 0.24) + 'px "Cairo", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('HOT OFFER', 0, 0);
      }
    } else if (ov.kind === 'sticker') {
      var stSize = (ov.size || 110) * scaleFactor;
      if (ov.stickerId === 'st_subscribe' || ov.stickerId === 'st_like') {
        boxW = stSize * 2.1; boxH = stSize * 0.68;
        ctx.fillStyle = ov.stickerId === 'st_subscribe' ? '#dc2626' : '#2563eb';
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, boxH / 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(3, stSize * 0.04);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 ' + Math.round(stSize * 0.3) + 'px "Montserrat", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ov.glyph, 0, 1);
      } else {
        boxW = stSize * 1.15; boxH = stSize * 1.15;
        ctx.font = Math.round(stSize) + 'px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ov.glyph || '✨', 0, 0);
      }
    } else if ((ov.kind === 'image' || ov.kind === 'video') && ov.sourceId) {
      var msrc = mediaSources.get(ov.sourceId);
      var mediaDrawable = msrc ? (ov.kind === 'video' ? getDrawableVideoEl(msrc, exportMode) : msrc.imgEl) : null;
      var targetPx = (ov.size || 240) * scaleFactor;
      if (msrc && msrc.needsRelink) {
        boxW = targetPx;
        boxH = targetPx * 0.62;
        ctx.fillStyle = '#1e293b';
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 12);
        ctx.fill();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fbbf24';
        ctx.font = '700 ' + Math.round(Math.max(11, boxH * 0.16)) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tr('ve_relink_short', 'OFFLINE · RELINK'), 0, 0);
      } else if (msrc && mediaDrawable) {
        var ovDrawable = mediaDrawable;
        var ovReady = true;
        var ovCacheHit = false;
        if (!exportMode && ov.kind === 'video') {
          if (mediaDrawable.seeking || mediaDrawable.readyState < 2) {
            scheduleSeekRepaint(mediaDrawable);
            if (msrc.lastFrameCanvas && msrc.lastFrameCanvas.width > 0 && msrc.lastFrameCanvas.height > 0) {
              ovDrawable = msrc.lastFrameCanvas;
              ovCacheHit = true;
            } else {
              ovReady = false;
            }
          } else {
            captureSourceLastFrame(msrc, mediaDrawable);
          }
        }
        if (ovReady) {
          var iw = ovCacheHit ? ovDrawable.width : (ov.kind === 'video' ? (mediaDrawable.videoWidth || msrc.width || 320) : (mediaDrawable.naturalWidth || 200));
          var ih = ovCacheHit ? ovDrawable.height : (ov.kind === 'video' ? (mediaDrawable.videoHeight || msrc.height || 320) : (mediaDrawable.naturalHeight || 200));
          var asp = iw / Math.max(1, ih);
          boxW = asp >= 1 ? targetPx : targetPx * asp;
          boxH = asp >= 1 ? targetPx / asp : targetPx;
          var brPct = Math.max(0, Math.min(50, Number(ov.borderRadius) || 0));
          var shPx = Math.max(0, Number(ov.shadowBlur) || 0) * scaleFactor;

          if (brPct > 0 && shPx > 0) {
            var obW = Math.max(2, Math.ceil(boxW));
            var obH = Math.max(2, Math.ceil(boxH));
            if (scratchCanvasB.width !== obW || scratchCanvasB.height !== obH) {
              scratchCanvasB.width = obW;
              scratchCanvasB.height = obH;
            }
            var obCtx = scratchCanvasB.getContext('2d');
            obCtx.clearRect(0, 0, scratchCanvasB.width, scratchCanvasB.height);
            obCtx.save();
            drawRoundedRect(obCtx, 0, 0, scratchCanvasB.width, scratchCanvasB.height, Math.min(scratchCanvasB.width, scratchCanvasB.height) * (brPct / 100));
            obCtx.clip();
            obCtx.drawImage(ovDrawable, 0, 0, scratchCanvasB.width, scratchCanvasB.height);
            obCtx.restore();

            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
            ctx.shadowBlur = shPx;
            ctx.shadowOffsetY = shPx * 0.32;
            ctx.drawImage(scratchCanvasB, -boxW / 2, -boxH / 2, boxW, boxH);
            ctx.restore();
          } else if (brPct > 0) {
            var radPx = Math.min(boxW, boxH) * (brPct / 100);
            ctx.save();
            drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, radPx);
            ctx.clip();
            ctx.drawImage(ovDrawable, -boxW / 2, -boxH / 2, boxW, boxH);
            ctx.restore();
          } else {
            ctx.save();
            if (shPx > 0) {
              ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
              ctx.shadowBlur = shPx;
              ctx.shadowOffsetY = shPx * 0.32;
            }
            ctx.drawImage(ovDrawable, -boxW / 2, -boxH / 2, boxW, boxH);
            ctx.restore();
          }
        }
      }
    }

    ctx.restore();
    return {
      id: ov.id,
      cx: cx,
      cy: cy,
      w: boxW * sx,
      h: boxH * sy,
      rot: ((ov.rotation || 0) * Math.PI) / 180
    };
  }

  function getGizmoMetrics(box, opts) {
    var cw = (opts && opts.canvasW) || 720;
    var ch = (opts && opts.canvasH) || 1280;
    var hw = box.w / 2 + 8;
    var hh = box.h / 2 + 8;
    if (opts && opts.isTrack1Clip) {
      hw = Math.max(48, Math.min(hw, cw * 0.44));
      hh = Math.max(48, Math.min(hh, ch * 0.42));
    }
    var rotDist = opts && opts.isTrack1Clip ? Math.min(24, Math.max(16, ch * 0.03)) : 28;
    box.gizmoHw = hw;
    box.gizmoHh = hh;
    box.gizmoRotDist = rotDist;
    return { hw: hw, hh: hh, rotDist: rotDist };
  }

  function drawOverlayGizmo(ctx, box, opts) {
    var m = getGizmoMetrics(box, opts);
    var hw = m.hw;
    var hh = m.hh;
    var rotDist = m.rotDist;
    ctx.save();
    ctx.translate(box.cx, box.cy);
    ctx.rotate(box.rot);

    ctx.strokeStyle = opts && opts.isTrack1Clip ? 'rgba(56, 189, 248, 0.85)' : '#38bdf8';
    ctx.lineWidth = opts && opts.isTrack1Clip ? 2 : 2.5;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
    ctx.setLineDash([]);

    // Top rotation stem + knob
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.lineTo(0, -hh - rotDist + 2);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, -hh - rotDist, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Live angle badge while rotating
    if (stageDrag && stageDrag.mode === 'rotate' && stageDrag.itemId === box.id) {
      var degTxt = String(stageDrag.curRotDeg || 0) + '°';
      ctx.font = '800 12px ui-monospace, monospace';
      var dw = Math.max(40, ctx.measureText(degTxt).width + 14);
      ctx.fillStyle = '#0f172a';
      drawRoundedRect(ctx, -dw / 2, -hh - rotDist - 32, dw, 20, 6);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(degTxt, 0, -hh - rotDist - 22);
    }

    // 4 Corner resize handles (nw, ne, sw, se)
    var corners = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh]
    ];
    for (var c = 0; c < corners.length; c++) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      drawRoundedRect(ctx, corners[c][0] - 7, corners[c][1] - 7, 14, 14, 4);
      ctx.fill();
      ctx.stroke();
    }

    // 4 Edge midpoint resize handles (n, s, w, e)
    var edgesH = [[0, -hh], [0, hh]];
    for (var eh = 0; eh < edgesH.length; eh++) {
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      drawRoundedRect(ctx, edgesH[eh][0] - 10, edgesH[eh][1] - 4.5, 20, 9, 4.5);
      ctx.fill();
      ctx.stroke();
    }
    var edgesV = [[-hw, 0], [hw, 0]];
    for (var ev = 0; ev < edgesV.length; ev++) {
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      drawRoundedRect(ctx, edgesV[ev][0] - 4.5, edgesV[ev][1] - 10, 9, 20, 4.5);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawSafeZonesOverlay(ctx, w, h, mode) {
    var plat = normalizeSafeZonesMode(mode || project.safeZones);
    if (plat === 'off') return;
    ctx.save();
    var topR = plat === 'tiktok' ? 0.12 : (plat === 'shorts' ? 0.10 : 0.11);
    var botR = plat === 'tiktok' ? 0.22 : (plat === 'shorts' ? 0.24 : 0.19);
    var sideR = plat === 'tiktok' ? 0.16 : (plat === 'shorts' ? 0.15 : 0.14);
    var topM = Math.round(h * topR);
    var botM = Math.round(h * botR);
    var sideM = Math.round(w * sideR);
    var leftM = Math.round(w * 0.04);

    ctx.fillStyle = plat === 'tiktok'
      ? 'rgba(236, 72, 153, 0.16)'
      : (plat === 'shorts' ? 'rgba(239, 68, 68, 0.16)' : 'rgba(168, 85, 247, 0.16)');
    ctx.fillRect(0, 0, w, topM);
    ctx.fillRect(0, h - botM, w, botM);
    ctx.fillRect(w - sideM, topM, sideM, h - topM - botM);

    // Subtle platform action icon guides along the right rail
    var iconCx = w - sideM * 0.5;
    var iconR = Math.max(8, Math.round(sideM * 0.24));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = Math.max(1.5, w * 0.003);
    var iconBaseY = h - botM - (plat === 'tiktok' ? 0.32 * h : 0.28 * h);
    for (var ic = 0; ic < 4; ic++) {
      ctx.beginPath();
      ctx.arc(iconCx, iconBaseY + ic * (iconR * 3.1), iconR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Bottom caption & title blocks preview silhouette
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    drawRoundedRect(ctx, leftM + 6, h - botM + Math.round(botM * 0.16), Math.max(40, w * 0.56), Math.max(8, Math.round(botM * 0.16)), 4);
    ctx.fill();
    drawRoundedRect(ctx, leftM + 6, h - botM + Math.round(botM * 0.42), Math.max(30, w * 0.42), Math.max(7, Math.round(botM * 0.13)), 4);
    ctx.fill();

    // Inner safe box
    ctx.strokeStyle = plat === 'tiktok'
      ? 'rgba(34, 211, 238, 0.9)'
      : (plat === 'shorts' ? 'rgba(248, 113, 113, 0.9)' : 'rgba(251, 191, 36, 0.9)');
    ctx.lineWidth = Math.max(2, w * 0.0035);
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(leftM, topM, w - sideM - leftM, h - topM - botM);
    ctx.setLineDash([]);

    var labelKey = plat === 'tiktok' ? 've_safezone_tiktok' : (plat === 'shorts' ? 've_safezone_shorts' : 've_safezone_reels');
    var labelDef = plat === 'tiktok' ? 'SAFE ZONE · TIKTOK' : (plat === 'shorts' ? 'SAFE ZONE · SHORTS' : 'SAFE ZONE · REELS');
    ctx.fillStyle = 'rgba(254, 240, 138, 0.95)';
    ctx.font = '700 ' + Math.max(11, Math.round(w * 0.022)) + 'px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(tr(labelKey, labelDef), leftM + 8, topM + Math.max(16, Math.round(w * 0.032)));
    ctx.restore();
  }

  function fitStageCanvasToViewport() {
    if (!el.stageViewport || !el.stageCanvas) return;
    var dims = getTargetDims(false);
    var rect = el.stageViewport.getBoundingClientRect();
    if (!rect || rect.width < 40 || rect.height < 40) return;
    var availW = Math.max(80, rect.width - 12);
    var availH = Math.max(80, rect.height - 12);
    var targetH = availH * 0.97;
    var aspect = dims.w / Math.max(1, dims.h);
    var targetW = targetH * aspect;
    var maxW = availW * 0.98;
    if (targetW > maxW) {
      targetW = maxW;
      targetH = targetW / Math.max(0.01, aspect);
    }
    el.stageCanvas.style.width = Math.max(40, Math.round(targetW)) + 'px';
    el.stageCanvas.style.height = Math.max(40, Math.round(targetH)) + 'px';
  }

  function renderStage(t, force) {
    if (!el.stageCanvas) return;
    var dims = getTargetDims(false);
    if (el.stageCanvas.width !== dims.w || el.stageCanvas.height !== dims.h) {
      el.stageCanvas.width = dims.w;
      el.stageCanvas.height = dims.h;
    }
    fitStageCanvasToViewport();
    var ctx = el.stageCanvas.getContext('2d');
    renderCompositeFrame(ctx, t, dims.w, dims.h, { exportMode: false });

    if (el.stageDim) {
      var expDims = getTargetDims(true);
      el.stageDim.textContent = expDims.w + '×' + expDims.h;
    }
    if (el.tcNow) el.tcNow.textContent = formatTC(t);
    if (el.tcTotal) el.tcTotal.textContent = formatTC(getTotalDuration());
  }

  /* ============================================================================
     3-TRACK NON-LINEAR TIMELINE RENDERER & INTERACTION
     ============================================================================ */
  function getTimelineViewport() {
    var total = Math.max(1, getTimelineCanvasDuration());
    var viewDur = Math.max(1, total / Math.max(1, tlZoom));
    var extraOpenSpan = tlZoom <= 1.01 ? Math.min(MAX_TIMELINE_SEC - viewDur, total * 0.5) : 0;
    var maxStart = Math.max(total - viewDur, extraOpenSpan);
    var viewStart = maxStart * Math.max(0, Math.min(1, tlPan));
    return { total: total, viewDur: viewDur, viewStart: viewStart };
  }

  function timeToTlX(t, width, vp) {
    return ((t - vp.viewStart) / Math.max(0.01, vp.viewDur)) * width;
  }

  function tlXToTime(x, width, vp) {
    var upper = Math.min(MAX_TIMELINE_SEC, Math.max(vp.total, vp.viewStart + vp.viewDur));
    return Math.max(0, Math.min(upper, vp.viewStart + (x / Math.max(1, width)) * vp.viewDur));
  }

  function getTimelineLanes(totalH) {
    var h = Math.max(92, Math.round(totalH || 117));
    if (h <= 175) {
      var cRulerH = h < 130 ? 15 : 17;
      var cGap = h < 135 ? 2 : 3;
      var cAvail = Math.max(68, h - cRulerH - cGap * 3);
      var cFxH = Math.max(14, Math.round(cAvail * 0.18));
      var cT2H = Math.max(20, Math.round(cAvail * 0.28));
      var cT1H = Math.max(20, Math.round(cAvail * 0.27));
      var cT3H = Math.max(18, cAvail - cFxH - cT2H - cT1H);
      var cFxTop = cRulerH;
      var cT2Top = cFxTop + cFxH + cGap;
      var cT1Top = cT2Top + cT2H + cGap;
      var cT3Top = cT1Top + cT1H + cGap;
      return {
        h: h,
        compact: true,
        rulerH: cRulerH,
        fx: { top: cFxTop, height: cFxH, bot: cFxTop + cFxH },
        t2: { top: cT2Top, height: cT2H, bot: cT2Top + cT2H },
        t1: { top: cT1Top, height: cT1H, bot: cT1Top + cT1H },
        t3: { top: cT3Top, height: cT3H, bot: cT3Top + cT3H }
      };
    }

    var rulerH = 22;
    var gap = 4;
    var avail = Math.max(130, h - rulerH - gap * 4);
    var fxH = Math.max(22, Math.round(avail * 0.17));
    var t2H = Math.max(42, Math.round(avail * 0.31));
    var t1H = Math.max(38, Math.round(avail * 0.30));
    var t3H = Math.max(26, avail - fxH - t2H - t1H);

    var fxTop = rulerH + 2;
    var t2Top = fxTop + fxH + gap;
    var t1Top = t2Top + t2H + gap;
    var t3Top = t1Top + t1H + gap;
    return {
      h: h,
      compact: false,
      rulerH: rulerH,
      fx: { top: fxTop, height: fxH, bot: fxTop + fxH },
      t2: { top: t2Top, height: t2H, bot: t2Top + t2H },
      t1: { top: t1Top, height: t1H, bot: t1Top + t1H },
      t3: { top: t3Top, height: t3H, bot: t3Top + t3H }
    };
  }

  function computeOverlaySubLanes(t2Lane) {
    var byId = new Map();
    if (!project.overlays || !project.overlays.length || !t2Lane) {
      return { byId: byId, numLanes: 1 };
    }
    var sorted = project.overlays.map(function (ov, idx) {
      return { ov: ov, idx: idx };
    }).sort(function (a, b) {
      return (a.ov.startTime - b.ov.startTime) || (a.ov.endTime - b.ov.endTime) || (a.idx - b.idx);
    });

    var maxSub = 3;
    var laneEnds = [-1, -1, -1];
    var maxUsed = 0;
    var assigned = [];

    for (var i = 0; i < sorted.length; i++) {
      var item = sorted[i].ov;
      var chosen = -1;
      for (var l = 0; l < maxSub; l++) {
        if (laneEnds[l] <= item.startTime + 0.01) {
          chosen = l;
          break;
        }
      }
      if (chosen < 0) {
        chosen = 0;
        for (var l2 = 1; l2 < maxSub; l2++) {
          if (laneEnds[l2] < laneEnds[chosen]) chosen = l2;
        }
      }
      laneEnds[chosen] = Math.max(laneEnds[chosen], item.endTime);
      if (chosen > maxUsed) maxUsed = chosen;
      assigned.push({ ov: item, subLane: chosen });
    }

    var numLanes = Math.max(1, Math.min(maxSub, maxUsed + 1));
    var pad = t2Lane.height > 36 ? 2 : 1;
    var gap = numLanes > 1 ? (t2Lane.height > 36 ? 2 : 1) : 0;
    var subH = Math.max(8, Math.floor((t2Lane.height - pad * 2 - gap * (numLanes - 1)) / numLanes));

    for (var j = 0; j < assigned.length; j++) {
      var entry = assigned[j];
      var top = t2Lane.top + pad + entry.subLane * (subH + gap);
      byId.set(entry.ov.id, { top: top, height: subH, subLane: entry.subLane });
    }
    return { byId: byId, numLanes: numLanes };
  }

  function renderStaticTimelineToCache(sctx, w, h, dpr, lanes, barPadY, vp) {
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.clearRect(0, 0, w, h);

    // Dynamic 4-Lane NLE Hierarchy synced to compact/resizable timeline height
    sctx.fillStyle = '#0b1120';
    sctx.fillRect(0, 0, w, h);

    sctx.fillStyle = '#111827';
    sctx.fillRect(0, 0, w, lanes.rulerH);
    sctx.fillStyle = '#1c1917';
    sctx.fillRect(0, lanes.fx.top, w, lanes.fx.height);
    sctx.fillStyle = '#13182e';
    sctx.fillRect(0, lanes.t2.top, w, lanes.t2.height);
    sctx.fillStyle = '#0f172a';
    sctx.fillRect(0, lanes.t1.top, w, lanes.t1.height);
    sctx.fillStyle = '#0b1d1c';
    sctx.fillRect(0, lanes.t3.top, w, lanes.t3.height);

    // Adaptive Pixel-Density Ruler Ticks (Major / Mid / Minor)
    var pxPerSec = w / Math.max(0.01, vp.viewDur);
    var majorStep, minorStep;
    if (pxPerSec >= 140) {
      majorStep = 0.5; minorStep = 0.1;
    } else if (pxPerSec >= 34) {
      majorStep = 1; minorStep = 0.2;
    } else if (pxPerSec >= 18) {
      majorStep = 2; minorStep = 1;
    } else if (pxPerSec >= 8) {
      majorStep = 5; minorStep = 1;
    } else if (pxPerSec >= 3.5) {
      majorStep = 10; minorStep = 1;
    } else {
      majorStep = 30; minorStep = 5;
    }

    var majorRatio = Math.max(1, Math.round(majorStep / minorStep));
    var firstMinorIdx = Math.ceil(vp.viewStart / minorStep - 1e-9);
    var lastMinorIdx = Math.floor((vp.viewStart + vp.viewDur) / minorStep + 1e-9);
    var majorTickH = Math.max(5, Math.round(lanes.rulerH * 0.36));
    var midTickH = Math.max(4, Math.round(lanes.rulerH * 0.27));
    var minorTickH = Math.max(3, Math.round(lanes.rulerH * 0.18));
    var labelY = Math.max(9, lanes.rulerH - majorTickH - 1);
    var lastLabelRightX = -Infinity;

    sctx.font = (lanes.compact ? '700 9.5px ' : '700 10px ') + 'ui-monospace, monospace';
    sctx.textAlign = 'left';
    sctx.textBaseline = 'alphabetic';

    for (var rk = firstMinorIdx; rk <= lastMinorIdx; rk++) {
      var tk = Number((rk * minorStep).toFixed(3));
      var tx = timeToTlX(tk, w, vp);
      if (tx < -1 || tx > w + 1) continue;
      var modMajor = ((rk % majorRatio) + majorRatio) % majorRatio;
      var isMajor = modMajor === 0;
      var isMid = !isMajor && (
        (majorRatio === 10 && (((rk % 5) + 5) % 5 === 0)) ||
        (majorRatio % 2 === 0 && majorRatio > 2 && modMajor === majorRatio / 2)
      );

      var tickH = isMajor ? majorTickH : (isMid ? midTickH : minorTickH);
      sctx.strokeStyle = isMajor ? 'rgba(148,163,184,0.56)' : (isMid ? 'rgba(148,163,184,0.38)' : 'rgba(148,163,184,0.22)');
      sctx.lineWidth = 1;
      sctx.beginPath();
      sctx.moveTo(tx, lanes.rulerH - tickH);
      sctx.lineTo(tx, lanes.rulerH);
      sctx.stroke();

      if (isMajor) {
        var rLbl = majorStep < 1 ? tk.toFixed(1) + 's' : Math.round(tk) + 's';
        var rLblW = sctx.measureText(rLbl).width;
        var rLblX = tx + 3;
        if (rLblX >= lastLabelRightX && rLblX + rLblW <= w - 4) {
          sctx.fillStyle = '#cbd5e1';
          sctx.fillText(rLbl, rLblX, labelY);
          lastLabelRightX = rLblX + rLblW + 6;
        }
      }
    }

    // Track 4 (FX): Timed Visual Effect Bars Above Video
    if (project.vfxClips && project.vfxClips.length) {
      for (var vi = 0; vi < project.vfxClips.length; vi++) {
        var vc = project.vfxClips[vi];
        var vx1 = timeToTlX(vc.startTime, w, vp);
        var vx2 = timeToTlX(vc.endTime, w, vp);
        if (vx2 < 0 || vx1 > w) continue;
        var vrx = Math.max(0, vx1 + 1);
        var vrw = Math.max(8, vx2 - vx1 - 2);
        var isVfxSel = selection.track === 4 && selection.id === vc.id;
        sctx.fillStyle = isVfxSel ? '#d97706' : '#78350f';
        drawRoundedRect(sctx, vrx, lanes.fx.top + barPadY, vrw, lanes.fx.height - barPadY * 2, 5);
        sctx.fill();
        sctx.strokeStyle = isVfxSel ? '#fde047' : 'rgba(251, 191, 36, 0.45)';
        sctx.lineWidth = isVfxSel ? 2 : 1;
        sctx.stroke();

        if (vrw > 34) {
          sctx.fillStyle = '#fef3c7';
          sctx.font = '700 10px sans-serif';
          sctx.fillText(('✨ ' + (vc.label || vc.vfxId)).slice(0, 18), vrx + 7, lanes.fx.top + Math.round(lanes.fx.height * 0.64));
        }
      }
    } else {
      sctx.fillStyle = 'rgba(251, 191, 36, 0.35)';
      sctx.font = '600 10px sans-serif';
      sctx.fillText(tr('ve_lane_fx', 'FX · Timed Visual Effects'), 40, lanes.fx.top + Math.round(lanes.fx.height * 0.64));
    }

    // Track 2: Multi-Lane Stacked Overlays (Text, Image Logos, Stickers & PiP Video)
    var ovLayout = computeOverlaySubLanes(lanes.t2);
    for (var oi = 0; oi < project.overlays.length; oi++) {
      var ov = project.overlays[oi];
      var ox1 = timeToTlX(ov.startTime, w, vp);
      var ox2 = timeToTlX(ov.endTime, w, vp);
      if (ox2 < 0 || ox1 > w) continue;
      var orx = Math.max(0, ox1 + 1);
      var orw = Math.max(6, ox2 - ox1 - 2);
      var ovBox = ovLayout.byId.get(ov.id) || { top: lanes.t2.top + barPadY, height: lanes.t2.height - barPadY * 2 };
      var isOvSel = selection.track === 2 && selection.id === ov.id;
      sctx.fillStyle = isOvSel ? (ov.kind === 'video' ? '#0891b2' : '#7e22ce') : (ov.kind === 'video' ? '#155e75' : '#4c1d95');
      drawRoundedRect(sctx, orx, ovBox.top, orw, ovBox.height, ovLayout.numLanes > 1 ? 3 : 5);
      sctx.fill();
      sctx.strokeStyle = isOvSel ? '#e879f9' : 'rgba(192,132,252,0.4)';
      sctx.lineWidth = isOvSel ? 2 : 1;
      sctx.stroke();

      if (orw > 34 && ovBox.height >= 10) {
        sctx.fillStyle = '#faf5ff';
        sctx.font = (ovBox.height < 14 ? '700 8.5px sans-serif' : '700 10px sans-serif');
        var ovTxt = ov.kind === 'text' ? (ov.text || 'Text') : ((ov.kind === 'video' ? '🎬 ' : (ov.kind === 'image' ? '🖼️ ' : '')) + (ov.label || ov.glyph || 'Layer'));
        sctx.fillText(ovTxt.slice(0, 20), orx + 6, ovBox.top + Math.round(ovBox.height * 0.72));
      }
    }

    // Track 1: Main Video & Photo Clips
    var layout = getClipLayout();
    for (var i = 0; i < layout.length; i++) {
      var item = layout[i];
      var x1 = timeToTlX(item.start, w, vp);
      var x2 = timeToTlX(item.end, w, vp);
      if (x2 < 0 || x1 > w) continue;
      var rx = Math.max(0, x1 + 1);
      var rw = Math.max(6, x2 - x1 - 2);
      var isSel = selection.track === 1 && selection.id === item.clip.id;

      sctx.fillStyle = isSel ? '#1d4ed8' : '#1e3a5f';
      drawRoundedRect(sctx, rx, lanes.t1.top + barPadY, rw, lanes.t1.height - barPadY * 2, 6);
      sctx.fill();

      sctx.strokeStyle = isSel ? '#38bdf8' : 'rgba(148,163,184,0.35)';
      sctx.lineWidth = isSel ? 2 : 1;
      sctx.stroke();

      var src = mediaSources.get(item.clip.sourceId);
      if (src && src.peaks && rw > 24) {
        sctx.fillStyle = 'rgba(125, 211, 252, 0.32)';
        var bars = Math.min(src.peaks.length, Math.floor(rw / 3));
        var waveBaseY = lanes.t1.bot - (lanes.compact ? 3 : 6);
        var waveMaxH = Math.max(8, lanes.t1.height * 0.34);
        for (var b = 0; b < bars; b++) {
          var pk = src.peaks[Math.floor((b / bars) * src.peaks.length)] || 0.1;
          var bh = Math.max(2, pk * waveMaxH);
          sctx.fillRect(rx + 3 + b * 3, waveBaseY - bh, 2, bh);
        }
      }

      if (rw > 44) {
        if (lanes.compact) {
          sctx.fillStyle = '#f8fafc';
          sctx.font = '700 10.5px sans-serif';
          var compactLbl = (item.clip.label || 'Clip').slice(0, 14) + ' · ' + item.duration.toFixed(1) + 's';
          sctx.fillText(compactLbl, rx + 7, lanes.t1.top + Math.round(lanes.t1.height * 0.64));
        } else {
          sctx.fillStyle = '#f8fafc';
          sctx.font = '700 11px sans-serif';
          sctx.fillText((item.clip.label || 'Clip').slice(0, 18), rx + 8, lanes.t1.top + 19);
          sctx.fillStyle = '#cbd5e1';
          sctx.font = '600 10px ui-monospace, monospace';
          sctx.fillText(item.duration.toFixed(1) + 's · ' + item.clip.speed.toFixed(1) + 'x', rx + 8, lanes.t1.top + 34);
        }
      }

      // Transition diamond only when adjacent to next clip
      var nxt = layout[i + 1];
      if (nxt && Math.abs(nxt.start - item.end) < 0.08 && item.clip.transition !== 'none') {
        var cyT1 = lanes.t1.top + Math.round(lanes.t1.height * 0.5);
        sctx.fillStyle = '#fbbf24';
        sctx.beginPath();
        sctx.moveTo(x2, cyT1 - 7);
        sctx.lineTo(x2 + 5, cyT1);
        sctx.lineTo(x2, cyT1 + 7);
        sctx.lineTo(x2 - 5, cyT1);
        sctx.closePath();
        sctx.fill();
      }
    }

    // Track 3: Multi-Clip Secondary Audio & Music
    if (project.musicClips && project.musicClips.length) {
      for (var mi = 0; mi < project.musicClips.length; mi++) {
        var m = project.musicClips[mi];
        if (!m) continue;
        var mdur = musicClipDur(m);
        var mx1 = timeToTlX(m.offset, w, vp);
        var mx2 = timeToTlX(Math.min(vp.total, m.offset + mdur), w, vp);
        if (mx2 < 0 || mx1 > w) continue;
        var mrx = Math.max(0, mx1 + 1);
        var mrw = Math.max(8, mx2 - mx1 - 2);
        var isMSel = selection.track === 3 && selection.id === m.id;
        var isMMuted = !!m.muted;
        sctx.fillStyle = m.needsRelink ? '#78350f' : (isMMuted ? (isMSel ? '#475569' : '#334155') : (isMSel ? '#047857' : '#064e3b'));
        drawRoundedRect(sctx, mrx, lanes.t3.top + barPadY, mrw, lanes.t3.height - barPadY * 2, 5);
        sctx.fill();
        sctx.strokeStyle = m.needsRelink ? '#fbbf24' : (isMMuted ? (isMSel ? '#cbd5e1' : 'rgba(148,163,184,0.45)') : (isMSel ? '#34d399' : 'rgba(52,211,153,0.4)'));
        sctx.lineWidth = isMSel ? 2 : 1;
        sctx.stroke();

        if (m.buffer && m.peaks && mrw > 20) {
          sctx.fillStyle = isMMuted ? 'rgba(148, 163, 184, 0.32)' : 'rgba(110, 231, 183, 0.5)';
          var totalBufDur = Math.max(0.1, m.buffer.duration);
          var startRatio = Math.max(0, m.srcStart / totalBufDur);
          var spanRatio = Math.max(0.02, (m.srcEnd - m.srcStart) / totalBufDur);
          var mbars = Math.min(m.peaks.length, Math.floor(mrw / 3));
          var cyWave = lanes.t3.top + Math.round(lanes.t3.height * 0.58);
          for (var mb = 0; mb < mbars; mb++) {
            var pIdx = Math.min(m.peaks.length - 1, Math.floor((startRatio + (mb / Math.max(1, mbars)) * spanRatio) * m.peaks.length));
            var mpk = m.peaks[pIdx] || 0.1;
            var mbh = Math.max(2, mpk * Math.max(8, lanes.t3.height * 0.45));
            sctx.fillRect(mrx + 3 + mb * 3, cyWave - mbh / 2, 2, mbh);
          }
        }
        if (mrw > 48) {
          sctx.fillStyle = isMMuted ? '#cbd5e1' : '#ecfdf5';
          sctx.font = '700 10px sans-serif';
          var audPrefix = m.needsRelink ? '⚠ ' : (isMMuted ? '🔇 ' : '');
          sctx.fillText(audPrefix + m.name.slice(0, 22), mrx + 8, lanes.t3.top + Math.round(lanes.t3.height * 0.64));
        }
      }
    } else {
      sctx.fillStyle = 'rgba(148,163,184,0.35)';
      sctx.font = '600 10.5px sans-serif';
      sctx.fillText(tr('ve_lane_t3', 'T3 · Music / Voiceover'), 40, lanes.t3.top + Math.round(lanes.t3.height * 0.64));
    }

    // Track Labels
    var badgeH = lanes.compact ? 13 : 15;
    var badgeTopOff = function (lane) { return lane.top + Math.max(0, Math.round((lane.height - badgeH) / 2)); };
    var badgeTextOff = lanes.compact ? 10 : 11;
    sctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    sctx.fillRect(4, badgeTopOff(lanes.fx), 24, badgeH);
    sctx.fillRect(4, badgeTopOff(lanes.t2), 24, badgeH);
    sctx.fillRect(4, badgeTopOff(lanes.t1), project.videoLocked ? 38 : 24, badgeH);
    sctx.fillRect(4, badgeTopOff(lanes.t3), 24, badgeH);
    sctx.fillStyle = '#fbbf24';
    sctx.font = '800 9.5px ui-monospace, monospace';
    sctx.fillText('FX', 9, badgeTopOff(lanes.fx) + badgeTextOff);
    sctx.fillStyle = '#e2e8f0';
    sctx.fillText('T2', 9, badgeTopOff(lanes.t2) + badgeTextOff);
    sctx.fillStyle = project.videoLocked ? '#fbbf24' : '#e2e8f0';
    sctx.fillText(project.videoLocked ? 'T1🔒' : 'T1', 9, badgeTopOff(lanes.t1) + badgeTextOff);
    sctx.fillStyle = '#e2e8f0';
    sctx.fillText('T3', 9, badgeTopOff(lanes.t3) + badgeTextOff);
  }

  function drawTimelineDynamicOverlays(ctx, w, h, lanes, vp) {
    // Magnetic Snap Guideline & Live Drag Timestamp Badge
    if (tlClipDrag && tlClipDrag.active) {
      if (tlClipDrag.snapTime !== null && tlClipDrag.snapTime !== undefined) {
        var snapX = timeToTlX(tlClipDrag.snapTime, w, vp);
        if (snapX >= 0 && snapX <= w) {
          ctx.save();
          ctx.strokeStyle = '#22d3ee';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(snapX, 0);
          ctx.lineTo(snapX, h);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      var tipTxt = formatTC(tlClipDrag.curStart) + ' → ' + formatTC(tlClipDrag.curStart + tlClipDrag.dur);
      ctx.save();
      ctx.font = '800 10px ui-monospace, monospace';
      var tipW = Math.max(118, ctx.measureText(tipTxt).width + 14);
      var tipCx = timeToTlX(tlClipDrag.curStart + tlClipDrag.dur * 0.5, w, vp);
      var tipX = Math.max(4, Math.min(w - tipW - 4, tipCx - tipW / 2));
      var tipY = tlClipDrag.track === 4 ? 4 : (tlClipDrag.track === 2 ? Math.max(4, lanes.t2.top - 18) : (tlClipDrag.track === 1 ? Math.max(4, lanes.t1.top - 18) : Math.max(4, lanes.t3.top - 18)));
      ctx.fillStyle = '#0f172a';
      drawRoundedRect(ctx, tipX, tipY, tipW, 18, 4);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText(tipTxt, tipX + tipW / 2, tipY + 12.5);
      ctx.textAlign = 'left';
      ctx.restore();
    }

    // Interactive Scissors / Razor Hover Guideline
    if (scissorsMode && scissorsHover) {
      var sxCut = timeToTlX(scissorsHover.time, w, vp);
      if (sxCut >= 0 && sxCut <= w) {
        var laneTop = scissorsHover.track === 4 ? lanes.fx.top : (scissorsHover.track === 2 ? lanes.t2.top : (scissorsHover.track === 1 ? lanes.t1.top : (scissorsHover.track === 3 ? lanes.t3.top : lanes.fx.top)));
        var laneBot = scissorsHover.track === 4 ? lanes.fx.bot : (scissorsHover.track === 2 ? lanes.t2.bot : (scissorsHover.track === 1 ? lanes.t1.bot : (scissorsHover.track === 3 ? lanes.t3.bot : lanes.t3.bot)));

        ctx.save();
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(sxCut, lanes.rulerH);
        ctx.lineTo(sxCut, h);
        ctx.stroke();

        ctx.strokeStyle = scissorsHover.hit ? '#f97316' : '#fb923c';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(sxCut, laneTop);
        ctx.lineTo(sxCut, laneBot);
        ctx.stroke();
        ctx.setLineDash([]);

        var badgeTxt = '✂ ' + formatTC(scissorsHover.time);
        ctx.font = '800 10px ui-monospace, monospace';
        var bw = Math.max(66, ctx.measureText(badgeTxt).width + 12);
        var bx = Math.max(2, Math.min(w - bw - 2, sxCut - bw / 2));
        ctx.fillStyle = scissorsHover.hit ? '#ea580c' : '#334155';
        drawRoundedRect(ctx, bx, 2, bw, 17, 4);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(badgeTxt, bx + bw / 2, 13.5);
        ctx.textAlign = 'left';
        ctx.restore();
      }
    }

    // Live Ruler Hover Hairline & Timestamp Badge
    if (rulerHoverTime !== null && !scissorsMode && !(tlClipDrag && tlClipDrag.active)) {
      var rhX = timeToTlX(rulerHoverTime, w, vp);
      if (rhX >= 0 && rhX <= w) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(rhX, lanes.rulerH);
        ctx.lineTo(rhX, h);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rhX, 0);
        ctx.lineTo(rhX, lanes.rulerH);
        ctx.stroke();

        var rhTxt = rulerHoverTime.toFixed(2) + 's';
        ctx.font = '800 9.5px ui-monospace, monospace';
        var rhW = Math.max(46, ctx.measureText(rhTxt).width + 10);
        var rhBx = Math.max(2, Math.min(w - rhW - 2, rhX - rhW / 2));
        var rhH = Math.min(16, Math.max(13, lanes.rulerH - 2));
        ctx.fillStyle = '#0284c7';
        drawRoundedRect(ctx, rhBx, 1, rhW, rhH, 3);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(rhTxt, rhBx + rhW / 2, 1 + rhH / 2 + 0.5);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.restore();
      }
    }

    // Playhead line (matched to Audio Editor Studio style)
    var px = timeToTlX(playhead, w, vp);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(px - 6, 0);
    ctx.lineTo(px + 6, 0);
    ctx.lineTo(px, 9);
    ctx.closePath();
    ctx.fill();
  }

  function renderTimeline() {
    if (!el.tlCanvas || !el.tlStage) return;
    if (isStageExpanded() && isPlaying) {
      tlStaticDirty = true;
      return;
    }

    var rect = el.tlStage.getBoundingClientRect();
    var w = Math.max(320, Math.round(rect.width || 800));
    var lanes = getTimelineLanes(rect.height || 117);
    var h = lanes.h;
    var barPadY = lanes.compact ? (h < 130 ? 1 : 2) : 3;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var pw = Math.round(w * dpr);
    var ph = Math.round(h * dpr);
    if (el.tlCanvas.width !== pw || el.tlCanvas.height !== ph) {
      el.tlCanvas.width = pw;
      el.tlCanvas.height = ph;
      tlStaticDirty = true;
    }

    var ctx = el.tlCanvas.getContext('2d');
    var vp = getTimelineViewport();

    // Fast Playhead-Only Blit During Active Playback
    if (isPlaying && !tlStaticDirty && tlStaticCacheCanvas.width === pw && tlStaticCacheCanvas.height === ph) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(tlStaticCacheCanvas, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawTimelineDynamicOverlays(ctx, w, h, lanes, vp);
      return;
    }

    if (tlStaticCacheCanvas.width !== pw || tlStaticCacheCanvas.height !== ph) {
      tlStaticCacheCanvas.width = pw;
      tlStaticCacheCanvas.height = ph;
    }
    var sctx = tlStaticCacheCanvas.getContext('2d');
    renderStaticTimelineToCache(sctx, w, h, dpr, lanes, barPadY, vp);
    tlStaticDirty = false;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(tlStaticCacheCanvas, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawTimelineDynamicOverlays(ctx, w, h, lanes, vp);

    syncTimelineTrimHandles(w, vp, lanes);
  }

  function syncTimelineTrimHandles(width, vp, lanes) {
    if (!el.handleStart || !el.handleEnd) return;
    var hs = el.handleStart;
    var he = el.handleEnd;
    hs.classList.remove('is-vfx-lane', 'is-overlay-lane', 'is-audio-lane', 'is-hidden');
    he.classList.remove('is-vfx-lane', 'is-overlay-lane', 'is-audio-lane', 'is-hidden');

    var lns = lanes || getTimelineLanes(el.tlStage ? el.tlStage.getBoundingClientRect().height : 135);
    var activeLane = lns.t1;

    var startT = null, endT = null;
    if (selection.track === 4 && selection.id) {
      var vc = project.vfxClips.find(function (v) { return v.id === selection.id; });
      if (vc) {
        startT = vc.startTime;
        endT = vc.endTime;
        hs.classList.add('is-vfx-lane');
        he.classList.add('is-vfx-lane');
        activeLane = lns.fx;
      }
    } else if (selection.track === 1 && selection.id) {
      var layout = getClipLayout();
      var found = layout.find(function (l) { return l.clip.id === selection.id; });
      if (found) {
        startT = found.start;
        endT = found.end;
        activeLane = lns.t1;
      }
    } else if (selection.track === 2 && selection.id) {
      var ov = project.overlays.find(function (o) { return o.id === selection.id; });
      if (ov) {
        startT = ov.startTime;
        endT = ov.endTime;
        hs.classList.add('is-overlay-lane');
        he.classList.add('is-overlay-lane');
        var ovMap = computeOverlaySubLanes(lns.t2);
        var subBox = ovMap.byId.get(ov.id);
        activeLane = subBox ? { top: subBox.top - 1, height: subBox.height + 2 } : lns.t2;
      }
    } else if (selection.track === 3 && selection.id) {
      var mc = project.musicClips.find(function (m) { return m.id === selection.id; });
      if (mc) {
        startT = mc.offset;
        endT = Math.min(vp.total, mc.offset + musicClipDur(mc));
        hs.classList.add('is-audio-lane');
        he.classList.add('is-audio-lane');
        activeLane = lns.t3;
      }
    }

    if (startT === null || endT === null) {
      hs.classList.add('is-hidden');
      he.classList.add('is-hidden');
      return;
    }

    var sx = timeToTlX(startT, width, vp);
    var ex = timeToTlX(endT, width, vp);
    var hPad = lns.compact ? 2 : 3;
    hs.style.left = Math.max(0, Math.min(width, sx)) + 'px';
    he.style.left = Math.max(0, Math.min(width, ex)) + 'px';
    hs.style.top = (activeLane.top + hPad) + 'px';
    hs.style.height = Math.max(16, activeLane.height - hPad * 2) + 'px';
    he.style.top = (activeLane.top + hPad) + 'px';
    he.style.height = Math.max(16, activeLane.height - hPad * 2) + 'px';
  }

  /* ============================================================================
     TIMELINE ACTIONS (SCISSORS, SPLIT, TRIM, ZOOM, DELETE, DUPLICATE, FREEZE)
     ============================================================================ */
  function setTimelineZoom(nextZoom, anchorTime) {
    var oldZoom = tlZoom;
    var clamped = Math.max(1, Math.min(20, Math.round((Number(nextZoom) || 1) * 10) / 10));
    if (clamped === 1) {
      tlZoom = 1;
      tlPan = 0;
    } else {
      var total = Math.max(1, getTimelineCanvasDuration());
      var anchor = anchorTime !== undefined ? anchorTime : playhead;
      var oldViewDur = Math.max(1, total / oldZoom);
      var oldStart = Math.max(0, total - oldViewDur) * tlPan;
      var relPos = (anchor - oldStart) / Math.max(0.01, oldViewDur);
      relPos = Math.max(0.05, Math.min(0.95, relPos));

      var newViewDur = Math.max(1, total / clamped);
      var newMaxStart = Math.max(0, total - newViewDur);
      var desiredStart = anchor - relPos * newViewDur;
      tlZoom = clamped;
      tlPan = newMaxStart > 0.001 ? Math.max(0, Math.min(1, desiredStart / newMaxStart)) : 0;
    }
    invalidateTimelineCache();
    syncAllUI();
    renderTimeline();
  }

  function toggleScissorsMode(force) {
    scissorsMode = typeof force === 'boolean' ? force : !scissorsMode;
    if (!scissorsMode) scissorsHover = null;
    if (el.tlStage) el.tlStage.classList.toggle('is-scissors', scissorsMode);
    if (el.btnScissors) {
      el.btnScissors.classList.toggle('is-active', scissorsMode);
      el.btnScissors.setAttribute('aria-pressed', scissorsMode ? 'true' : 'false');
    }
    if (el.btnMobScissors) {
      el.btnMobScissors.classList.toggle('is-active', scissorsMode);
      el.btnMobScissors.setAttribute('aria-pressed', scissorsMode ? 'true' : 'false');
    }
    if (scissorsMode) {
      showToast(tr('ve_scissors_on', 'Scissors active — click any clip, text, or audio bar to cut'), 'ok');
    }
    renderTimeline();
  }

  function cutTrack1ClipAt(t) {
    var layout = getClipLayout();
    var target = layout.find(function (item) {
      return t > item.start + 0.12 && t < item.end - 0.12;
    });
    if (!target) return false;
    pushUndo();
    var c = target.clip;
    var splitSrcOffset = (t - target.start) * (c.speed || 1);
    var splitSrcTime = c.srcStart + splitSrcOffset;
    var leftClip = Object.assign({}, c, { srcEnd: splitSrcTime });
    var rightClip = Object.assign({}, c, { id: nextId('clip'), startTime: t, srcStart: splitSrcTime, linkedAudioId: '' });
    project.clips.splice(target.index, 1, leftClip, rightClip);

    // Keep linked Track 3 separated audio clipped in lockstep with Track 1 video
    var linkedAud = findLinkedAudioForClip(c);
    if (linkedAud) {
      var mIdx = project.musicClips.indexOf(linkedAud);
      var mDur = musicClipDur(linkedAud);
      var mEnd = linkedAud.offset + mDur;
      if (t > linkedAud.offset + 0.12 && t < mEnd - 0.12 && mIdx !== -1) {
        var mRate = musicClipRate(linkedAud);
        var mCutSrcTime = linkedAud.srcStart + (t - linkedAud.offset) * mRate;
        var mOrigEnd = linkedAud.srcEnd;
        linkedAud.srcEnd = mCutSrcTime;
        linkedAud.linkedClipId = leftClip.id;
        leftClip.linkedAudioId = linkedAud.id;

        var rightAud = cloneMusicClip(linkedAud);
        rightAud.id = nextId('aud');
        rightAud.offset = t;
        rightAud.srcStart = mCutSrcTime;
        rightAud.srcEnd = mOrigEnd;
        rightAud.linkedClipId = rightClip.id;
        rightClip.linkedAudioId = rightAud.id;
        project.musicClips.splice(mIdx + 1, 0, rightAud);
      }
    }

    selection = { track: 1, id: rightClip.id };
    if (isPlaying) scheduleWebAudioPlayback(playhead);
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
    showToast(tr('ve_split_ok', 'Clip split cleanly'), 'ok');
    return true;
  }

  function cutTrack2OverlayAt(t, preferredId) {
    var idx = -1;
    for (var i = project.overlays.length - 1; i >= 0; i--) {
      var o = project.overlays[i];
      if (preferredId && o.id !== preferredId) continue;
      if (t > o.startTime + 0.18 && t < o.endTime - 0.18) { idx = i; break; }
    }
    if (idx < 0 && preferredId) {
      for (var j = project.overlays.length - 1; j >= 0; j--) {
        var o2 = project.overlays[j];
        if (t > o2.startTime + 0.18 && t < o2.endTime - 0.18) { idx = j; break; }
      }
    }
    if (idx < 0) return false;
    pushUndo();
    var ov = project.overlays[idx];
    var origEnd = ov.endTime;
    ov.endTime = t;
    var rightOv = Object.assign({}, ov, { id: nextId('ov'), startTime: t, endTime: origEnd });
    project.overlays.splice(idx + 1, 0, rightOv);
    selection = { track: 2, id: rightOv.id };
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
    showToast(tr('ve_ov_split_ok', 'Overlay split cleanly'), 'ok');
    return true;
  }

  function cutTrack3AudioAt(t, preferredId) {
    var idx = -1;
    for (var i = 0; i < project.musicClips.length; i++) {
      var m = project.musicClips[i];
      if (preferredId && m.id !== preferredId) continue;
      var mEnd = m.offset + musicClipDur(m);
      if (t > m.offset + 0.14 && t < mEnd - 0.14) { idx = i; break; }
    }
    if (idx < 0) return false;
    pushUndo();
    var mc = project.musicClips[idx];
    var cutSrcTime = mc.srcStart + (t - mc.offset) * musicClipRate(mc);
    var origSrcEnd = mc.srcEnd;
    mc.srcEnd = cutSrcTime;
    var rightAud = cloneMusicClip(mc);
    rightAud.id = nextId('aud');
    rightAud.offset = t;
    rightAud.srcStart = cutSrcTime;
    rightAud.srcEnd = origSrcEnd;
    project.musicClips.splice(idx + 1, 0, rightAud);
    selection = { track: 3, id: rightAud.id };
    if (isPlaying) scheduleWebAudioPlayback(playhead);
    syncAllUI();
    renderTimeline();
    showToast(tr('ve_audio_split_ok', 'Audio clip split cleanly'), 'ok');
    return true;
  }

  function cutTrack4VfxAt(t, preferredId) {
    var idx = -1;
    for (var i = project.vfxClips.length - 1; i >= 0; i--) {
      var v = project.vfxClips[i];
      if (preferredId && v.id !== preferredId) continue;
      if (t > v.startTime + 0.18 && t < v.endTime - 0.18) { idx = i; break; }
    }
    if (idx < 0 && preferredId) {
      for (var j = project.vfxClips.length - 1; j >= 0; j--) {
        var v2 = project.vfxClips[j];
        if (t > v2.startTime + 0.18 && t < v2.endTime - 0.18) { idx = j; break; }
      }
    }
    if (idx < 0) return false;
    pushUndo();
    var vc = project.vfxClips[idx];
    var origEnd = vc.endTime;
    vc.endTime = t;
    var rightVc = Object.assign({}, vc, { id: nextId('vfx'), startTime: t, endTime: origEnd });
    project.vfxClips.splice(idx + 1, 0, rightVc);
    selection = { track: 4, id: rightVc.id };
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
    showToast(tr('ve_vfx_split_ok', 'VFX clip split cleanly'), 'ok');
    return true;
  }

  function splitAtPlayhead() {
    if (selection.track === 4 && selection.id && cutTrack4VfxAt(playhead, selection.id)) return;
    if (selection.track === 2 && selection.id && cutTrack2OverlayAt(playhead, selection.id)) return;
    if (selection.track === 3 && selection.id && cutTrack3AudioAt(playhead, selection.id)) return;
    if (cutTrack1ClipAt(playhead)) return;
    showToast(tr('ve_err_split_pos', 'Move the playhead or click inside a clip (away from edges) to cut.'), 'err');
  }

  function deleteSelectedItem() {
    if (selection.track === 4 && selection.id) {
      pushUndo();
      project.vfxClips = project.vfxClips.filter(function (v) { return v.id !== selection.id; });
      selection = project.vfxClips.length
        ? { track: 4, id: project.vfxClips[0].id }
        : { track: 1, id: project.clips[0] ? project.clips[0].id : null };
      gizmoVisible = false;
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      showToast(tr('ve_deleted_ok', 'Item removed and timeline updated'), 'ok');
      return;
    }
    if (selection.track === 2 && selection.id) {
      pushUndo();
      project.overlays = project.overlays.filter(function (o) { return o.id !== selection.id; });
      selection = { track: 1, id: project.clips[0] ? project.clips[0].id : null };
      gizmoVisible = false;
      cleanupUnreferencedSources();
      renderRelinkBar();
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      showToast(tr('ve_deleted_ok', 'Item removed and timeline updated'), 'ok');
      return;
    }
    if (selection.track === 3 && selection.id && project.musicClips.length) {
      pushUndo();
      var delAudId = selection.id;
      project.musicClips = project.musicClips.filter(function (m) { return m.id !== delAudId; });
      project.clips.forEach(function (cl) {
        if (cl && cl.linkedAudioId === delAudId) cl.linkedAudioId = '';
      });
      selection = project.musicClips.length
        ? { track: 3, id: project.musicClips[0].id }
        : { track: 1, id: project.clips[0] ? project.clips[0].id : null };
      gizmoVisible = false;
      if (isPlaying) scheduleWebAudioPlayback(playhead);
      renderRelinkBar();
      syncAllUI();
      renderTimeline();
      showToast(tr('ve_deleted_ok', 'Item removed and timeline updated'), 'ok');
      return;
    }
    if (!project.clips.length) return;
    var idx = project.clips.findIndex(function (c) { return c.id === selection.id; });
    if (idx < 0) idx = 0;
    pushUndo();
    // Non-ripple delete: remove selected clip and its linked Track 3 audio without collapsing remaining clips
    var removedClip = project.clips.splice(idx, 1)[0];
    if (removedClip) {
      var hasOtherSameSrc = !!(removedClip.sourceId && project.clips.some(function (cl) { return cl.sourceId === removedClip.sourceId; }));
      project.musicClips = project.musicClips.filter(function (mc) {
        if (!mc) return false;
        if (mc.linkedClipId && mc.linkedClipId === removedClip.id) return false;
        if (removedClip.linkedAudioId && mc.id === removedClip.linkedAudioId) return false;
        if (!mc.linkedClipId && !hasOtherSameSrc && removedClip.sourceId && mc.sourceVideoId === removedClip.sourceId) return false;
        return true;
      });
    }
    cleanupUnreferencedSources();
    renderRelinkBar();
    var nextSel = project.clips.length ? project.clips[Math.min(idx, project.clips.length - 1)] : null;
    selection = { track: 1, id: nextSel ? nextSel.id : null };
    if (!nextSel) gizmoVisible = false;
    playhead = Math.min(playhead, Math.max(0, getTotalDuration()));
    if (isPlaying) scheduleWebAudioPlayback(playhead);
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
    showToast(tr('ve_deleted_ok', 'Item removed and timeline updated'), 'ok');
  }

  function closeAllGaps() {
    if (!project.clips.length) return;
    pushUndo();
    var layout = getClipLayout();
    var cur = 0;
    var packed = [];
    for (var i = 0; i < layout.length; i++) {
      var c = layout[i].clip;
      var oldStart = c.startTime || 0;
      c.startTime = cur;
      shiftLinkedAudioForClip(c, c.startTime - oldStart);
      cur += clipDur(c);
      packed.push(c);
    }
    project.clips = packed;
    playhead = Math.min(playhead, Math.max(0, getTotalDuration()));
    if (isPlaying) scheduleWebAudioPlayback(playhead);
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
    showToast(tr('ve_gaps_closed_ok', 'All Track 1 gaps closed'), 'ok');
  }

  function duplicateSelectedItem() {
    if (selection.track === 4 && selection.id) {
      var vc = project.vfxClips.find(function (v) { return v.id === selection.id; });
      if (!vc) return;
      pushUndo();
      var vDur = Math.max(MIN_OVERLAY_DUR, vc.endTime - vc.startTime);
      var newSt = Math.min(Math.max(0, MAX_TIMELINE_SEC - MIN_OVERLAY_DUR), vc.endTime);
      var copyVc = Object.assign({}, vc, {
        id: nextId('vfx'),
        startTime: newSt,
        endTime: Math.min(MAX_TIMELINE_SEC, newSt + vDur)
      });
      project.vfxClips.push(copyVc);
      selection = { track: 4, id: copyVc.id };
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      return;
    }
    if (selection.track === 2 && selection.id) {
      var ov = project.overlays.find(function (o) { return o.id === selection.id; });
      if (!ov) return;
      pushUndo();
      var copyOv = Object.assign({}, ov, {
        id: nextId('ov'),
        x: Math.min(0.88, ov.x + 0.05),
        y: Math.min(0.88, ov.y + 0.05)
      });
      project.overlays.push(copyOv);
      selection = { track: 2, id: copyOv.id };
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      return;
    }
    if (selection.track === 3 && selection.id) {
      var mc = project.musicClips.find(function (m) { return m.id === selection.id; });
      if (!mc) return;
      pushUndo();
      var mDur = musicClipDur(mc);
      var copyMc = cloneMusicClip(mc);
      copyMc.id = nextId('aud');
      copyMc.offset = Math.min(Math.max(0, getTotalDuration() - MIN_CLIP_DUR), mc.offset + mDur);
      project.musicClips.push(copyMc);
      selection = { track: 3, id: copyMc.id };
      syncAllUI();
      renderTimeline();
      return;
    }
    var clip = getActiveClip();
    if (!clip) return;
    var dur = clipDur(clip);
    var endT = getMaxTrack1End();
    if (endT + dur > MAX_TIMELINE_SEC) {
      showError(tr('ve_err_max_dur', 'Cannot duplicate — timeline would exceed 5 minutes.'));
      return;
    }
    pushUndo();
    var idx = project.clips.findIndex(function (c) { return c.id === clip.id; });
    var dup = Object.assign({}, clip, { id: nextId('clip'), startTime: endT, linkedAudioId: '' });
    var linkedAud = findLinkedAudioForClip(clip);
    if (linkedAud) {
      var dupAud = cloneMusicClip(linkedAud);
      dupAud.id = nextId('aud');
      dupAud.offset = endT;
      dupAud.linkedClipId = dup.id;
      dup.linkedAudioId = dupAud.id;
      project.musicClips.push(dupAud);
    }
    project.clips.splice(idx + 1, 0, dup);
    selection = { track: 1, id: dup.id };
    if (isPlaying) scheduleWebAudioPlayback(playhead);
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
  }

  function moveSelectedClip(dir) {
    if (selection.track !== 1 || !selection.id) return;
    var layout = getClipLayout();
    var pos = layout.findIndex(function (l) { return l.clip.id === selection.id; });
    if (pos < 0) return;
    if (layout.length <= 1) {
      pushUndo();
      var single = layout[0].clip;
      var oldStart = single.startTime || 0;
      single.startTime = Math.max(0, Math.min(MAX_TIMELINE_SEC - layout[0].duration, oldStart + dir * 0.5));
      shiftLinkedAudioForClip(single, single.startTime - oldStart);
    } else {
      var target = pos + dir;
      if (target < 0 || target >= layout.length) return;
      pushUndo();
      var a = layout[pos];
      var b = layout[target];
      var oldAStart = a.clip.startTime || 0;
      var oldBStart = b.clip.startTime || 0;
      if (dir < 0) {
        a.clip.startTime = b.start;
        b.clip.startTime = a.clip.startTime + a.duration;
      } else {
        b.clip.startTime = a.start;
        a.clip.startTime = b.clip.startTime + b.duration;
      }
      shiftLinkedAudioForClip(a.clip, a.clip.startTime - oldAStart);
      shiftLinkedAudioForClip(b.clip, b.clip.startTime - oldBStart);
    }
    if (isPlaying) scheduleWebAudioPlayback(playhead);
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
  }

  async function freezeFrameAtPlayhead() {
    if (!project.clips.length) return;
    if (getTotalDuration() + 2.5 > MAX_TIMELINE_SEC) {
      showError(tr('ve_err_max_dur', 'Maximum 5-minute timeline reached.'));
      return;
    }
    var dims = getTargetDims(false);
    var capCanvas = document.createElement('canvas');
    capCanvas.width = dims.w;
    capCanvas.height = dims.h;
    var cctx = capCanvas.getContext('2d');
    renderCompositeFrame(cctx, playhead, dims.w, dims.h, { exportMode: true, hideHandles: true });

    var blob = await new Promise(function (resolve) { capCanvas.toBlob(resolve, 'image/png'); });
    capCanvas.width = 0; capCanvas.height = 0;
    if (!blob) return;

    var url = registerObjectUrl(URL.createObjectURL(blob));
    var img = new Image();
    await new Promise(function (resolve, reject) {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });

    var src = {
      id: nextId('src'),
      kind: 'image',
      name: 'Freeze_' + formatTC(playhead),
      url: url,
      videoEl: null,
      imgEl: img,
      audioBuffer: null,
      peaks: null,
      width: dims.w,
      height: dims.h,
      duration: 2.5
    };
    mediaSources.set(src.id, src);

    pushUndo();
    var layout = getClipLayout();
    var inside = layout.find(function (l) { return playhead > l.start + 0.12 && playhead < l.end - 0.12; });
    var freezeClip = {
      id: nextId('clip'),
      sourceId: src.id,
      label: src.name,
      kind: 'image',
      startTime: inside ? playhead : getMaxTrack1End(),
      srcStart: 0,
      srcEnd: 2.5,
      speed: 1.0,
      framing: 'contain',
      posX: 0.5,
      posY: 0.5,
      scale: 1.0,
      rotation: 0,
      flipH: false,
      flipV: false,
      transition: 'dissolve',
      transDur: 0.4
    };

    if (inside) {
      var c = inside.clip;
      var splitSrc = c.srcStart + (playhead - inside.start) * (c.speed || 1);
      var left = Object.assign({}, c, { srcEnd: splitSrc });
      var right = Object.assign({}, c, { id: nextId('clip'), startTime: playhead + 2.5, srcStart: splitSrc, linkedAudioId: '' });
      for (var k = inside.index + 1; k < project.clips.length; k++) {
        if ((project.clips[k].startTime || 0) >= inside.end - 0.05) {
          project.clips[k].startTime = (project.clips[k].startTime || 0) + 2.5;
          shiftLinkedAudioForClip(project.clips[k], 2.5);
        }
      }
      project.clips.splice(inside.index, 1, left, freezeClip, right);
      var fAud = findLinkedAudioForClip(c);
      if (fAud) {
        var fAudIdx = project.musicClips.indexOf(fAud);
        var fAudEnd = fAud.offset + musicClipDur(fAud);
        if (playhead > fAud.offset + 0.12 && playhead < fAudEnd - 0.12 && fAudIdx !== -1) {
          var fRate = musicClipRate(fAud);
          var fCutSrc = fAud.srcStart + (playhead - fAud.offset) * fRate;
          var fOrigEnd = fAud.srcEnd;
          fAud.srcEnd = fCutSrc;
          fAud.linkedClipId = left.id;
          left.linkedAudioId = fAud.id;

          var rightFreezeAud = cloneMusicClip(fAud);
          rightFreezeAud.id = nextId('aud');
          rightFreezeAud.offset = playhead + 2.5;
          rightFreezeAud.srcStart = fCutSrc;
          rightFreezeAud.srcEnd = fOrigEnd;
          rightFreezeAud.linkedClipId = right.id;
          right.linkedAudioId = rightFreezeAud.id;
          project.musicClips.splice(fAudIdx + 1, 0, rightFreezeAud);
        } else {
          shiftLinkedAudioForClip(left, 0);
        }
      }
    } else {
      project.clips.push(freezeClip);
    }
    selection = { track: 1, id: freezeClip.id };
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
    showToast(tr('ve_freeze_ok', '2.5s Freeze Frame inserted'), 'ok');
  }

  /* ============================================================================
     PLAYBACK ENGINE (VIDEO + MULTI-CLIP AUDIO + TRACK 3 MUSIC)
     ============================================================================ */
  function stopAudioNodes() {
    for (var i = 0; i < playingAudioNodes.length; i++) {
      try { playingAudioNodes[i].stop(); } catch (_e) {}
      try { playingAudioNodes[i].disconnect(); } catch (_e) {}
    }
    playingAudioNodes = [];
    if (activeVideoAudioEl) {
      try { activeVideoAudioEl.muted = true; } catch (_e) {}
      activeVideoAudioEl = null;
    }
    mediaSources.forEach(function (src) {
      if (src.videoEl && !src.videoEl.paused) {
        try { src.videoEl.pause(); src.videoEl.muted = true; } catch (_e) {}
      }
      if (src.proxyVideoEl && !src.proxyVideoEl.paused) {
        try { src.proxyVideoEl.pause(); src.proxyVideoEl.muted = true; } catch (_e) {}
      }
    });
  }

  function scheduleWebAudioPlayback(fromSec) {
    stopAudioNodes();
    audioClockAnchorCtxTime = 0;
    audioClockAnchorPlayhead = fromSec;
    audioClockActive = false;
    var ctx = ensureAudioCtx();
    if (!ctx) return;
    var lead = 0.03;
    var now = ctx.currentTime + lead;
    if (ctx.state === 'running') {
      audioClockAnchorCtxTime = now;
      audioClockAnchorPlayhead = fromSec;
      audioClockActive = true;
    }

    // Track 1 decoded audio buffers (if present)
    if (!project.videoMuted && project.videoVol > 0) {
      var vidGainVal = Math.max(0, Math.min(1.5, project.videoVol / 100));
      var layout = getClipLayout();
      layout.forEach(function (item) {
        if (item.end <= fromSec) return;
        var src = mediaSources.get(item.clip.sourceId);
        if (!src || !src.audioBuffer) return;
        var startInTimeline = Math.max(fromSec, item.start);
        var delay = startInTimeline - fromSec;
        var clipOffset = item.clip.srcStart + (startInTimeline - item.start) * (item.clip.speed || 1);
        var playDur = Math.max(0.05, (item.end - startInTimeline) * (item.clip.speed || 1));
        if (clipOffset >= src.audioBuffer.duration) return;

        var source = ctx.createBufferSource();
        source.buffer = src.audioBuffer;
        source.playbackRate.value = Math.max(0.25, Math.min(3.0, item.clip.speed || 1));
        var g = ctx.createGain();
        g.gain.value = vidGainVal;
        source.connect(g);
        g.connect(ctx.destination);
        source.start(now + delay, clipOffset, Math.min(playDur, src.audioBuffer.duration - clipOffset));
        playingAudioNodes.push(source);
      });
    }

    // Track 3 Multi-Clip Music / Voiceover Mixer
    for (var mi = 0; mi < project.musicClips.length; mi++) {
      var m = project.musicClips[mi];
      if (!m || !m.buffer || m.muted || m.volume <= 0) continue;
      var r = musicClipRate(m);
      var mDur = musicClipDur(m);
      var mEnd = m.offset + mDur;
      if (mEnd > fromSec) {
        var mStartTl = Math.max(fromSec, m.offset);
        var mDelay = mStartTl - fromSec;
        var mBufOffset = m.srcStart + (mStartTl - m.offset) * r;
        var mSpanSrc = Math.min((mEnd - mStartTl) * r, m.buffer.duration - mBufOffset);
        var mPlayDur = mSpanSrc / r;
        if (mPlayDur > 0.05 && mSpanSrc > 0.01) {
          var mSrc = ctx.createBufferSource();
          mSrc.buffer = m.buffer;
          mSrc.playbackRate.value = r;
          var mg = ctx.createGain();
          var targetVol = Math.max(0, Math.min(2.0, m.volume / 100));
          var t0 = now + mDelay;
          var tEnd = t0 + mPlayDur;
          var fadeIn = Math.min(m.fadeIn || 0, mPlayDur * 0.45);
          var fadeOut = Math.min(m.fadeOut || 0, mPlayDur * 0.45);

          if (fadeIn > 0.02 && mStartTl === m.offset) {
            mg.gain.setValueAtTime(0.0001, t0);
            mg.gain.linearRampToValueAtTime(targetVol, t0 + fadeIn);
          } else {
            mg.gain.setValueAtTime(targetVol, t0);
          }
          if (fadeOut > 0.02) {
            mg.gain.setValueAtTime(targetVol, Math.max(t0, tEnd - fadeOut));
            mg.gain.linearRampToValueAtTime(0.0001, tEnd);
          }
          mSrc.connect(mg);
          mg.connect(ctx.destination);
          mSrc.start(t0, mBufOffset, mSpanSrc);
          playingAudioNodes.push(mSrc);
        }
      }
    }
  }

  function startPlayback() {
    var total = getTotalDuration();
    if (total <= 0.05) return;
    if (playhead >= total - 0.05) playhead = 0;
    isPlaying = true;
    gizmoVisible = false;
    closeDrawer();
    syncFloatingContextBar();

    if (previewQualityMode === 'auto') {
      var idealStart = shouldStartAutoAt360() ? 360 : 480;
      if (autoQualityTier !== idealStart) {
        autoQualityTier = idealStart;
        syncPlaybackQualUI();
      }
    }

    var playStartTimelineSec = playhead;
    var playStartWallTs = performance.now();
    lastTickTs = playStartWallTs;
    var lastStageRenderTs = 0;
    var lastTimelineRenderTs = playStartWallTs;
    var autoWindowStartTs = playStartWallTs;
    var autoRafCount = 0;
    var autoLowFpsSinceTs = 0;
    var lastRenderCostMs = 0;

    // Sync active video element positions & trigger playback BEFORE scheduling Web Audio so A/V start aligned
    syncActiveVideosForTimestamp(playhead, { forceSeek: true, startPlaying: true });
    scheduleWebAudioPlayback(playhead);
    syncPlayButtons();

    function clearVideoFrameHook() {
      if (rvfcVideoEl && rvfcHandle && typeof rvfcVideoEl.cancelVideoFrameCallback === 'function') {
        try { rvfcVideoEl.cancelVideoFrameCallback(rvfcHandle); } catch (_e) {}
      }
      rvfcVideoEl = null;
      rvfcHandle = 0;
    }

    function hookActiveVideoFrameCallback() {
      var layout = getClipLayout();
      var activeVid = null;
      for (var li = 0; li < layout.length; li++) {
        if (playhead >= layout[li].start && playhead <= layout[li].end) {
          var vSrc = mediaSources.get(layout[li].clip.sourceId);
          var candidate = getDrawableVideoEl(vSrc, false);
          if (candidate && typeof candidate.requestVideoFrameCallback === 'function') {
            activeVid = candidate;
          }
          break;
        }
      }
      if (activeVid === rvfcVideoEl && rvfcHandle) return;
      clearVideoFrameHook();
      if (!activeVid || !isPlaying) return;
      rvfcVideoEl = activeVid;
      var onVideoFrame = function () {
        if (!isPlaying || rvfcVideoEl !== activeVid) {
          rvfcHandle = 0;
          return;
        }
        var nowTs = performance.now();
        if (audioClockActive && audioCtx && audioCtx.state === 'running' && audioCtx.currentTime >= audioClockAnchorCtxTime) {
          playhead = Math.min(getTotalDuration(), audioClockAnchorPlayhead + Math.max(0, audioCtx.currentTime - audioClockAnchorCtxTime));
        }
        if (!lastStageRenderTs || nowTs - lastStageRenderTs >= 12) {
          var rt0 = nowTs;
          renderStage(playhead, false);
          lastRenderCostMs = performance.now() - rt0;
          lastStageRenderTs = nowTs;
        }
        if (isPlaying && typeof activeVid.requestVideoFrameCallback === 'function') {
          rvfcHandle = activeVid.requestVideoFrameCallback(onVideoFrame);
        }
      };
      rvfcHandle = activeVid.requestVideoFrameCallback(onVideoFrame);
    }

    // Render first frame & timeline immediately
    renderStage(playhead, false);
    renderTimeline();
    lastStageRenderTs = playStartWallTs;
    lastTimelineRenderTs = playStartWallTs;
    hookActiveVideoFrameCallback();

    function checkAutoQualityGovernor(nowTs, renderCostMs) {
      if (previewQualityMode !== 'auto') return;
      var winElapsed = nowTs - autoWindowStartTs;
      var budgetMs = Math.max(24, getStageIntervalMs() * 0.88);
      if (winElapsed >= 450 || renderCostMs > budgetMs) {
        var rollingRafFps = winElapsed > 40 ? (autoRafCount * 1000) / winElapsed : 60;
        if (rollingRafFps < 24 || renderCostMs > budgetMs) {
          if (!autoLowFpsSinceTs) autoLowFpsSinceTs = nowTs;
          if (nowTs - autoLowFpsSinceTs >= 800) {
            var tiers = [480, 360, 240, 144];
            var curIdx = tiers.indexOf(autoQualityTier);
            if (curIdx !== -1 && curIdx < tiers.length - 1) {
              autoQualityTier = tiers[curIdx + 1];
              autoLowFpsSinceTs = 0;
              autoWindowStartTs = nowTs;
              autoRafCount = 0;
              syncPlaybackQualUI();
            }
          }
        } else {
          autoLowFpsSinceTs = 0;
        }
        if (winElapsed >= 450) {
          autoWindowStartTs = nowTs;
          autoRafCount = 0;
        }
      }
    }

    function step(ts) {
      if (!isPlaying) return;
      lastTickTs = ts;
      if (audioClockActive && audioCtx && audioCtx.state === 'running' && audioCtx.currentTime >= audioClockAnchorCtxTime) {
        playhead = audioClockAnchorPlayhead + Math.max(0, audioCtx.currentTime - audioClockAnchorCtxTime);
      } else {
        playhead = playStartTimelineSec + Math.max(0, (ts - playStartWallTs) / 1000);
      }
      autoRafCount++;

      var dur = getTotalDuration();
      if (playhead >= dur) {
        playhead = 0;
        stopPlayback();
        syncActiveVideosForTimestamp(playhead, { forceSeek: true, startPlaying: false });
        renderStage(playhead, true);
        renderTimeline();
        return;
      }

      if (el.tcNow) el.tcNow.textContent = formatTC(playhead);
      if (!lastTimelineRenderTs || ts - lastTimelineRenderTs >= 50) {
        renderTimeline();
        lastTimelineRenderTs = ts;
      }
      hookActiveVideoFrameCallback();

      var stageInterval = getStageIntervalMs();
      if (!lastStageRenderTs || ts - lastStageRenderTs >= stageInterval) {
        var t0 = performance.now();
        renderStage(playhead, false);
        lastRenderCostMs = performance.now() - t0;
        lastStageRenderTs = ts;
      }
      checkAutoQualityGovernor(ts, lastRenderCostMs);

      rafId = requestAnimationFrame(step);
    }
    rafId = requestAnimationFrame(step);
  }

  function stopPlayback() {
    var wasPlaying = isPlaying;
    isPlaying = false;
    audioClockActive = false;
    if (rvfcVideoEl && rvfcHandle && typeof rvfcVideoEl.cancelVideoFrameCallback === 'function') {
      try { rvfcVideoEl.cancelVideoFrameCallback(rvfcHandle); } catch (_e) {}
    }
    rvfcVideoEl = null;
    rvfcHandle = 0;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    stopAudioNodes();
    scratchCanvasA.width = 0;
    scratchCanvasA.height = 0;
    scratchCanvasB.width = 0;
    scratchCanvasB.height = 0;
    syncPlayButtons();
    syncFloatingContextBar();
    if (wasPlaying && !isExporting) {
      renderTimeline();
    }
    wakeProxyWaiters();
  }

  function togglePlayback() {
    if (isExporting) return;
    if (isPlaying) {
      stopPlayback();
      renderStage(playhead, true);
      renderTimeline();
    } else {
      startPlayback();
    }
  }

  function seekPlayhead(sec) {
    var wasPlaying = isPlaying;
    if (wasPlaying) stopPlayback();
    playhead = Math.max(0, Math.min(getTotalDuration(), sec));
    syncActiveVideosForTimestamp(playhead, { forceSeek: true, startPlaying: false });
    renderStage(playhead, true);
    renderTimeline();
    if (wasPlaying) startPlayback();
  }

  function syncPlayButtons() {
    if (el.playIcon) el.playIcon.textContent = isPlaying ? '❚❚' : '▶';
    if (el.playLabel) el.playLabel.textContent = isPlaying ? tr('ve_btn_pause', 'Pause') : tr('ve_btn_play', 'Play');
    if (el.btnMobPlay) el.btnMobPlay.textContent = isPlaying ? tr('ve_btn_pause', 'Pause') : tr('ve_mob_play', 'Play / Pause');
  }

  /* ============================================================================
     MP4 EXPORT ENGINE (mp4-muxer + WebCodecs + MediaRecorder Fallback)
     ============================================================================ */
  function seekVideoDeterministic(vid, targetTime) {
    return new Promise(function (resolve) {
      if (!vid) return resolve();
      var clamped = Math.max(0, Math.min(vid.duration || targetTime, targetTime));
      if (Math.abs(vid.currentTime - clamped) < 0.012 && vid.readyState >= 2) {
        return resolve();
      }
      var done = false;
      var finish = function () {
        if (done) return;
        done = true;
        vid.removeEventListener('seeked', finish);
        clearTimeout(tmo);
        resolve();
      };
      var tmo = setTimeout(finish, 320);
      vid.addEventListener('seeked', finish, { once: true });
      try { vid.currentTime = clamped; } catch (_e) { finish(); }
    });
  }

  async function renderMixedAudioBuffer(totalDur, sampleRate) {
    var hasT1Audio = !project.videoMuted && project.videoVol > 0 && project.clips.some(function (c) {
      var s = mediaSources.get(c.sourceId);
      return s && s.audioBuffer;
    });
    var hasMusic = project.musicClips.some(function (m) {
      return m && m.buffer && !m.muted && m.volume > 0;
    });
    if (!hasT1Audio && !hasMusic) return null;

    var frames = Math.max(sampleRate, Math.ceil(totalDur * sampleRate));
    var offCtx = new OfflineAudioContext(2, frames, sampleRate);

    if (hasT1Audio) {
      var vidGain = Math.max(0, Math.min(1.5, project.videoVol / 100));
      var layout = getClipLayout();
      layout.forEach(function (item) {
        var s = mediaSources.get(item.clip.sourceId);
        if (!s || !s.audioBuffer) return;
        var source = offCtx.createBufferSource();
        source.buffer = s.audioBuffer;
        source.playbackRate.value = Math.max(0.25, Math.min(3.0, item.clip.speed || 1));
        var g = offCtx.createGain();
        g.gain.value = vidGain;
        source.connect(g);
        g.connect(offCtx.destination);
        var playDur = Math.min(item.duration * (item.clip.speed || 1), s.audioBuffer.duration - item.clip.srcStart);
        if (playDur > 0.02) source.start(item.start, item.clip.srcStart, playDur);
      });
    }

    if (hasMusic) {
      for (var mi = 0; mi < project.musicClips.length; mi++) {
        var m = project.musicClips[mi];
        if (!m || !m.buffer || m.muted || m.volume <= 0) continue;
        var r = musicClipRate(m);
        var mSrc = offCtx.createBufferSource();
        mSrc.buffer = m.buffer;
        mSrc.playbackRate.value = r;
        var mg = offCtx.createGain();
        var targetVol = Math.max(0, Math.min(2.0, m.volume / 100));
        var t0 = m.offset;
        var srcSpanAvail = Math.min(m.srcEnd - m.srcStart, Math.max(0, totalDur - t0) * r, m.buffer.duration - m.srcStart);
        var durAvail = srcSpanAvail / r;
        if (durAvail > 0.02 && srcSpanAvail > 0.01) {
          var fadeIn = Math.min(m.fadeIn || 0, durAvail * 0.45);
          var fadeOut = Math.min(m.fadeOut || 0, durAvail * 0.45);
          if (fadeIn > 0.02) {
            mg.gain.setValueAtTime(0.0001, t0);
            mg.gain.linearRampToValueAtTime(targetVol, t0 + fadeIn);
          } else {
            mg.gain.setValueAtTime(targetVol, t0);
          }
          if (fadeOut > 0.02) {
            mg.gain.setValueAtTime(targetVol, Math.max(t0, t0 + durAvail - fadeOut));
            mg.gain.linearRampToValueAtTime(0.0001, t0 + durAvail);
          }
          mSrc.connect(mg);
          mg.connect(offCtx.destination);
          mSrc.start(t0, m.srcStart, srcSpanAvail);
        }
      }
    }

    return await offCtx.startRendering();
  }

  function setExportProgressUI(visible, pct, statusText) {
    if (!el.exportProgress) return;
    el.exportProgress.classList.toggle('hide', !visible);
    if (el.exportPct) el.exportPct.textContent = Math.round(pct) + '%';
    if (el.exportFill) el.exportFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (statusText && el.exportStatus) el.exportStatus.textContent = statusText;
    if (el.btnExportMp4) el.btnExportMp4.disabled = visible;
    if (el.btnMobExport) el.btnMobExport.disabled = visible;
  }

  async function detectVideoConfig(w, h, fps) {
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
    var codecs = ['avc1.640028', 'avc1.4d002a', 'avc1.42001f'];
    var bitrate = (w * h > 950000 ? 6000000 : 3500000) * (fps >= 50 ? 1.35 : 1);
    for (var i = 0; i < codecs.length; i++) {
      try {
        var cfg = {
          codec: codecs[i],
          width: w,
          height: h,
          bitrate: Math.round(bitrate),
          framerate: fps
        };
        var res = await VideoEncoder.isConfigSupported(cfg);
        if (res && res.supported) return cfg;
      } catch (_e) {}
    }
    return null;
  }

  async function detectAudioConfig(sampleRate) {
    if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return null;
    var candidates = [
      { muxCodec: 'aac', codec: 'mp4a.40.2', bitrate: 128000 },
      { muxCodec: 'opus', codec: 'opus', bitrate: 128000 }
    ];
    for (var i = 0; i < candidates.length; i++) {
      try {
        var cfg = {
          codec: candidates[i].codec,
          sampleRate: sampleRate,
          numberOfChannels: 2,
          bitrate: candidates[i].bitrate
        };
        var res = await AudioEncoder.isConfigSupported(cfg);
        if (res && res.supported) return { muxCodec: candidates[i].muxCodec, encoderCfg: cfg };
      } catch (_e) {}
    }
    return null;
  }

  async function exportWithWebCodecs(dims, fps, totalDur, mixedAudio) {
    var vidCfg = await detectVideoConfig(dims.w, dims.h, fps);
    if (!vidCfg) return null;

    var sampleRate = mixedAudio ? mixedAudio.sampleRate : 48000;
    var audSupport = mixedAudio ? await detectAudioConfig(sampleRate) : null;

    var target = new ArrayBufferTarget();
    var muxer = new Muxer({
      target: target,
      video: { codec: 'avc', width: dims.w, height: dims.h, frameRate: fps },
      audio: audSupport ? { codec: audSupport.muxCodec, numberOfChannels: 2, sampleRate: sampleRate } : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    });

    var encoderErr = null;
    var videoEncoder = new VideoEncoder({
      output: function (chunk, meta) { muxer.addVideoChunk(chunk, meta); },
      error: function (e) { encoderErr = e; }
    });
    videoEncoder.configure(vidCfg);

    var audioEncoder = null;
    if (audSupport && mixedAudio) {
      audioEncoder = new AudioEncoder({
        output: function (chunk, meta) { muxer.addAudioChunk(chunk, meta); },
        error: function (e) { console.warn('AudioEncoder warning:', e); }
      });
      audioEncoder.configure(audSupport.encoderCfg);

      var chL = mixedAudio.getChannelData(0);
      var chR = mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : chL;
      var blockSize = 4096;
      for (var off = 0; off < mixedAudio.length; off += blockSize) {
        if (exportCancelled) break;
        var count = Math.min(blockSize, mixedAudio.length - off);
        var planar = new Float32Array(count * 2);
        planar.set(chL.subarray(off, off + count), 0);
        planar.set(chR.subarray(off, off + count), count);
        var ad = new AudioData({
          format: 'f32-planar',
          sampleRate: sampleRate,
          numberOfChannels: 2,
          numberOfFrames: count,
          timestamp: Math.round((off / sampleRate) * 1e6),
          data: planar
        });
        audioEncoder.encode(ad);
        ad.close();
      }
      await audioEncoder.flush();
      audioEncoder.close();
    }

    var offCanvas = document.createElement('canvas');
    offCanvas.width = dims.w;
    offCanvas.height = dims.h;
    var octx = offCanvas.getContext('2d');
    var layout = getClipLayout();
    var totalFrames = Math.max(1, Math.ceil(totalDur * fps));

    for (var f = 0; f < totalFrames; f++) {
      if (exportCancelled || encoderErr) break;
      var t = Math.min(totalDur - 0.001, f / fps);

      // Seek active Track 1 video clip(s) cleanly before drawing
      for (var li = 0; li < layout.length; li++) {
        var item = layout[li];
        var nextItem = layout[li + 1];
        var tDur = nextItem ? (item.clip.transDur || 0.4) : 0;
        if (t >= item.start - 0.05 && t <= item.end + 0.05) {
          var s = mediaSources.get(item.clip.sourceId);
          if (s && s.kind === 'video' && s.videoEl) {
            var srcT = item.clip.srcStart + Math.max(0, t - item.start) * (item.clip.speed || 1);
            await seekVideoDeterministic(s.videoEl, srcT);
          }
          if (nextItem && item.clip.transition !== 'none' && t >= item.end - tDur) {
            var ns = mediaSources.get(nextItem.clip.sourceId);
            if (ns && ns.kind === 'video' && ns.videoEl) {
              var nSrcT = nextItem.clip.srcStart + Math.max(0, t - (item.end - tDur)) * (nextItem.clip.speed || 1);
              await seekVideoDeterministic(ns.videoEl, nSrcT);
            }
          }
        }
      }

      // Seek active Track 2 PiP overlay video(s) deterministically before drawing
      for (var oi = 0; oi < project.overlays.length; oi++) {
        var ovExp = project.overlays[oi];
        if (ovExp.kind === 'video' && ovExp.sourceId && t >= ovExp.startTime - 0.04 && t <= ovExp.endTime + 0.04) {
          var ovSrc = mediaSources.get(ovExp.sourceId);
          if (ovSrc && ovSrc.kind === 'video' && ovSrc.videoEl) {
            var ovSrcT = (ovExp.srcStart || 0) + (Math.max(0, t - ovExp.startTime) % Math.max(0.25, ovSrc.duration || 5));
            await seekVideoDeterministic(ovSrc.videoEl, ovSrcT);
          }
        }
      }

      renderCompositeFrame(octx, t, dims.w, dims.h, { exportMode: true, hideHandles: true });

      var frame = new VideoFrame(offCanvas, {
        timestamp: Math.round((f / fps) * 1e6),
        duration: Math.round(1e6 / fps)
      });
      videoEncoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
      frame.close();

      while (videoEncoder.encodeQueueSize > 8 && !exportCancelled && !encoderErr) {
        await new Promise(function (r) { setTimeout(r, 12); });
      }
      if (f % 4 === 0 || f === totalFrames - 1) {
        setExportProgressUI(true, ((f + 1) / totalFrames) * 96, tr('ve_exporting', 'Exporting MP4 video…'));
        await new Promise(function (r) { setTimeout(r, 0); });
      }
    }

    offCanvas.width = 0; offCanvas.height = 0;

    if (exportCancelled) {
      try { videoEncoder.close(); } catch (_e) {}
      return 'cancelled';
    }
    if (encoderErr) {
      try { videoEncoder.close(); } catch (_e) {}
      throw encoderErr;
    }

    await videoEncoder.flush();
    videoEncoder.close();
    muxer.finalize();

    return new Blob([target.buffer], { type: 'video/mp4' });
  }

  async function exportWithMediaRecorderFallback(dims, fps, totalDur, mixedAudio) {
    if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder unsupported');
    var offCanvas = document.createElement('canvas');
    offCanvas.width = dims.w;
    offCanvas.height = dims.h;
    var octx = offCanvas.getContext('2d');
    var stream = offCanvas.captureStream(fps);

    var ctx = null, audioSrc = null;
    if (mixedAudio) {
      ctx = ensureAudioCtx();
      if (ctx) {
        var dest = ctx.createMediaStreamDestination();
        audioSrc = ctx.createBufferSource();
        audioSrc.buffer = mixedAudio;
        audioSrc.connect(dest);
        dest.stream.getAudioTracks().forEach(function (trTrack) { stream.addTrack(trTrack); });
      }
    }

    var mimeCandidates = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
    var chosenMime = mimeCandidates.find(function (m) { return MediaRecorder.isTypeSupported(m); }) || '';
    var recorder = new MediaRecorder(stream, chosenMime ? { mimeType: chosenMime, videoBitsPerSecond: 4500000 } : undefined);
    var chunks = [];
    recorder.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };

    var stopped = new Promise(function (resolve) { recorder.onstop = resolve; });
    recorder.start(250);
    if (audioSrc) audioSrc.start();

    var startTs = performance.now();
    var layout = getClipLayout();

    while (!exportCancelled) {
      var elapsed = (performance.now() - startTs) / 1000;
      if (elapsed >= totalDur) break;
      var curItem = layout.find(function (l) { return elapsed >= l.start && elapsed <= l.end; });
      if (curItem) {
        var s = mediaSources.get(curItem.clip.sourceId);
        if (s && s.kind === 'video' && s.videoEl) {
          var st = curItem.clip.srcStart + (elapsed - curItem.start) * (curItem.clip.speed || 1);
          if (Math.abs(s.videoEl.currentTime - st) > 0.25) {
            try { s.videoEl.currentTime = st; } catch (_e) {}
          }
          if (s.videoEl.paused) try { s.videoEl.play().catch(function () {}); } catch (_e) {}
        }
      }
      for (var oi2 = 0; oi2 < project.overlays.length; oi2++) {
        var ovFb = project.overlays[oi2];
        if (ovFb.kind === 'video' && ovFb.sourceId && elapsed >= ovFb.startTime && elapsed <= ovFb.endTime) {
          var oSrcFb = mediaSources.get(ovFb.sourceId);
          if (oSrcFb && oSrcFb.kind === 'video' && oSrcFb.videoEl) {
            var ost = (ovFb.srcStart || 0) + ((elapsed - ovFb.startTime) % Math.max(0.25, oSrcFb.duration || 5));
            if (Math.abs(oSrcFb.videoEl.currentTime - ost) > 0.25) {
              try { oSrcFb.videoEl.currentTime = ost; } catch (_e) {}
            }
            if (oSrcFb.videoEl.paused) try { oSrcFb.videoEl.play().catch(function () {}); } catch (_e) {}
          }
        }
      }
      renderCompositeFrame(octx, elapsed, dims.w, dims.h, { exportMode: true, hideHandles: true });
      setExportProgressUI(true, (elapsed / totalDur) * 96, tr('ve_exporting_fallback', 'Finalizing your video…'));
      await new Promise(function (r) { setTimeout(r, 1000 / Math.min(fps, 30)); });
    }

    if (audioSrc) try { audioSrc.stop(); } catch (_e) {}
    recorder.stop();
    await stopped;
    offCanvas.width = 0; offCanvas.height = 0;
    if (exportCancelled) return 'cancelled';
    var outType = chosenMime.indexOf('mp4') !== -1 ? 'video/mp4' : 'video/webm';
    return new Blob(chunks, { type: outType });
  }

  async function startExportMp4() {
    if (isExporting) return;
    var hasAnyContent = project.clips.length > 0 || project.overlays.length > 0 || project.musicClips.length > 0;
    if (!hasAnyContent) {
      showError(tr('ve_err_no_clips_export', 'Add at least one video, image, or text layer before exporting MP4.'));
      return;
    }
    stopPlayback();
    isExporting = true;
    exportCancelled = false;
    var dims = getTargetDims(true);
    var fps = Number(el.exportFps ? el.exportFps.value : 30) || 30;
    var totalDur = Math.max(0.5, getTotalDuration());

    setExportProgressUI(true, 2, tr('ve_export_prep', 'Mixing audio and preparing video…'));
    try {
      var mixedAudio = await renderMixedAudioBuffer(totalDur, 48000);
      var result = await exportWithWebCodecs(dims, fps, totalDur, mixedAudio);
      var ext = 'mp4';
      if (!result) {
        result = await exportWithMediaRecorderFallback(dims, fps, totalDur, mixedAudio);
        if (result instanceof Blob && result.type.indexOf('webm') !== -1) ext = 'webm';
      }
      if (result === 'cancelled') {
        showToast(tr('ve_export_cancelled', 'Export cancelled'), 'err');
      } else if (result instanceof Blob) {
        setExportProgressUI(true, 100, tr('ve_export_done', 'Export complete!'));
        var fname = 'imgsfix_reels_' + project.aspect.replace(':', 'x') + '_' + (el.exportRes ? el.exportRes.value : '1080p') + '.' + ext;
        triggerDownload(result, fname);
        showToast(tr('ve_export_ok', 'Video saved to your device!'), 'ok');
      }
    } catch (err) {
      console.error(err);
      showError(tr('ve_err_export', 'Unable to export video. Please try again.'));
    } finally {
      isExporting = false;
      scratchCanvasA.width = 0;
      scratchCanvasA.height = 0;
      scratchCanvasB.width = 0;
      scratchCanvasB.height = 0;
      setTimeout(function () { setExportProgressUI(false, 0, ''); }, 900);
      renderStage(playhead, true);
      wakeProxyWaiters();
    }
  }

  /* ============================================================================
     DYNAMIC CONTROLS BUILD & UI SYNC (ZERO INNERHTML)
     ============================================================================ */
  function populateStaticControls() {
    // 24+ Bilingual Fonts
    if (el.fontSelect) {
      while (el.fontSelect.firstChild) el.fontSelect.removeChild(el.fontSelect.firstChild);
      FONTS.forEach(function (f) {
        var opt = document.createElement('option');
        opt.value = f.name;
        opt.textContent = f.label;
        opt.style.fontFamily = '"' + f.name + '", sans-serif';
        el.fontSelect.appendChild(opt);
      });
    }

    // 7 CapCut Text Styles
    if (el.textStyleChips) {
      while (el.textStyleChips.firstChild) el.textStyleChips.removeChild(el.textStyleChips.firstChild);
      TEXT_STYLES.forEach(function (st) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 've-chip';
        b.dataset.styleId = st.id;
        b.textContent = isArabicLang() ? st.defAr : st.defEn;
        b.addEventListener('click', function () {
          applyTextStylePreset(st);
        });
        el.textStyleChips.appendChild(b);
      });
    }

    // Shapes, CTR Arrows & Creator Stickers
    if (el.stickerLibrary) {
      while (el.stickerLibrary.firstChild) el.stickerLibrary.removeChild(el.stickerLibrary.firstChild);
      STICKER_ITEMS.forEach(function (it) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 've-mini-btn';
        b.textContent = it.glyph + ' ' + (isArabicLang() ? it.ar : it.en);
        b.addEventListener('click', function () {
          addShapeOrStickerOverlay(it);
        });
        el.stickerLibrary.appendChild(b);
      });
    }

    // 8 Live VFX
    if (el.vfxChips) {
      while (el.vfxChips.firstChild) el.vfxChips.removeChild(el.vfxChips.firstChild);
      VFX_PRESETS.forEach(function (v) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 've-chip';
        b.dataset.vfxId = v.id;
        b.textContent = isArabicLang() ? v.ar : v.en;
        b.addEventListener('click', function () {
          pushUndo();
          var activeVc = selection.track === 4 ? getActiveVfxClip() : null;
          if (activeVc && v.id !== 'none') {
            activeVc.vfxId = v.id;
            activeVc.label = isArabicLang() ? v.ar : v.en;
          } else {
            project.vfx = v.id;
          }
          syncAllUI();
          renderStage(playhead, true);
          renderTimeline();
        });
        el.vfxChips.appendChild(b);
      });
    }

    // 18+ Color Grading Presets
    if (el.filterChips) {
      while (el.filterChips.firstChild) el.filterChips.removeChild(el.filterChips.firstChild);
      COLOR_PRESETS.forEach(function (f) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 've-chip';
        b.dataset.filterId = f.id;
        b.textContent = isArabicLang() ? f.ar : f.en;
        b.addEventListener('click', function () {
          pushUndo();
          project.filterPreset = f.id;
          syncAllUI();
          renderStage(playhead, true);
        });
        el.filterChips.appendChild(b);
      });
    }
  }

  function addNewTextOverlay() {
    var total = Math.max(1, getTotalDuration());
    var st = Math.min(playhead, Math.max(0, total - 0.5));
    var en = Math.min(total, st + 3.0);
    var isAr = isArabicLang();
    var style = TEXT_STYLES[0];
    pushUndo();
    var textAnimIn = (el.textAnim && el.textAnim.value) || 'pop';
    var textAnimOut = (el.textAnimOut && el.textAnimOut.value) || 'none';
    var ov = {
      id: nextId('ov'),
      kind: 'text',
      text: (el.textInput && el.textInput.value.trim()) ? el.textInput.value : (isAr ? 'عنوان قوي هنا 🔥' : 'WATCH THIS! 🔥'),
      font: (el.fontSelect && el.fontSelect.value) || (isAr ? 'Cairo' : 'Impact'),
      styleId: style.id,
      fill1: style.fill1,
      fill2: style.fill2,
      grad: style.grad,
      stroke: style.stroke,
      strokeW: style.strokeW,
      bgMode: style.bgMode,
      bg: style.bg,
      shadow: style.shadow,
      anim: textAnimIn,
      animIn: textAnimIn,
      animOut: textAnimOut,
      size: 74,
      opacity: 100,
      x: 0.5,
      y: 0.35 + (project.overlays.length % 3) * 0.14,
      scale: 1,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      startTime: st,
      endTime: Math.max(st + MIN_OVERLAY_DUR, en)
    };
    project.overlays.push(ov);
    selection = { track: 2, id: ov.id };
    gizmoVisible = true;
    setActiveTab('text', true);
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
  }

  function addTimedVfxClip(vfxId) {
    var chosenId = vfxId && vfxId !== 'none' ? vfxId : (project.vfx && project.vfx !== 'none' ? project.vfx : 'shake');
    var preset = VFX_PRESETS.find(function (v) { return v.id === chosenId; }) || VFX_PRESETS[1];
    var total = Math.max(2, getTotalDuration());
    var st = Math.min(Math.max(0, playhead), Math.max(0, total - 0.6));
    var en = Math.min(MAX_TIMELINE_SEC, Math.min(total, st + 2.5));
    if (en - st < 0.6) en = Math.min(MAX_TIMELINE_SEC, st + 2.5);
    pushUndo();
    var vc = {
      id: nextId('vfx'),
      vfxId: preset.id,
      label: isArabicLang() ? preset.ar : preset.en,
      intensity: project.vfxIntensity !== undefined ? project.vfxIntensity : 75,
      startTime: st,
      endTime: en
    };
    project.vfxClips.push(vc);
    selection = { track: 4, id: vc.id };
    gizmoVisible = false;
    setActiveTab('filters', true);
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
    showToast(tr('ve_vfx_added', 'Timed VFX effect clip added to FX track'), 'ok');
  }

  function applyTextStylePreset(st) {
    var ov = getActiveOverlay();
    if (!ov || ov.kind !== 'text') {
      addNewTextOverlay();
      ov = getActiveOverlay();
      if (!ov) return;
    } else {
      pushUndo();
    }
    ov.styleId = st.id;
    ov.fill1 = st.fill1;
    ov.fill2 = st.fill2;
    ov.grad = !!st.grad;
    ov.stroke = st.stroke;
    ov.strokeW = st.strokeW;
    ov.bgMode = st.bgMode;
    ov.bg = st.bg;
    ov.shadow = !!st.shadow;
    ov.shadow3d = !!st.shadow3d;
    ov.glow = st.glow || '';
    syncAllUI();
    renderStage(playhead, true);
  }

  function addShapeOrStickerOverlay(it) {
    var total = Math.max(1, getTotalDuration());
    var st = Math.min(playhead, Math.max(0, total - 0.5));
    var en = Math.min(total, st + 3.0);
    pushUndo();
    var ov = {
      id: nextId('ov'),
      kind: it.kind,
      stickerId: it.id,
      glyph: it.glyph,
      label: isArabicLang() ? it.ar : it.en,
      fill1: it.kind === 'shape' ? '#ef4444' : '#ffffff',
      stroke: '#ffffff',
      anim: 'pop',
      animIn: 'pop',
      animOut: 'none',
      size: it.kind === 'shape' ? 140 : 108,
      opacity: 100,
      borderRadius: 0,
      blendMode: 'source-over',
      x: 0.5,
      y: 0.5,
      scale: 1,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      startTime: st,
      endTime: Math.max(st + MIN_OVERLAY_DUR, en)
    };
    project.overlays.push(ov);
    selection = { track: 2, id: ov.id };
    gizmoVisible = true;
    setActiveTab('stickers', true);
    syncAllUI();
    renderStage(playhead, true);
    renderTimeline();
  }

  function syncAllUI() {
    // Aspect ratios, Safe Zones & Playback Quality
    el.aspectBtns.forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.veAspect === project.aspect);
    });
    var szMode = normalizeSafeZonesMode(project.safeZones);
    if (el.btnSafeZone) {
      el.btnSafeZone.classList.toggle('is-active', szMode !== 'off');
      el.btnSafeZone.setAttribute('aria-pressed', szMode !== 'off' ? 'true' : 'false');
      if (szMode === 'tiktok') el.btnSafeZone.textContent = tr('ve_btn_safezone_tiktok', 'Safe: TikTok');
      else if (szMode === 'reels') el.btnSafeZone.textContent = tr('ve_btn_safezone_reels', 'Safe: Reels');
      else if (szMode === 'shorts') el.btnSafeZone.textContent = tr('ve_btn_safezone_shorts', 'Safe: Shorts');
      else el.btnSafeZone.textContent = tr('ve_btn_safezone', 'Safe Zones');
    }
    syncPlaybackQualUI();
    syncStageFullscreenButtonUI();

    // Track 1 Panel
    var clip = getActiveClip();
    if (el.clipNameBadge) el.clipNameBadge.textContent = clip ? clip.label.slice(0, 18) : '--';
    if (clip) {
      if (el.clipSpeed) el.clipSpeed.value = String(clip.speed || 1);
      if (el.clipSpeedVal) el.clipSpeedVal.textContent = (clip.speed || 1).toFixed(2) + 'x';
      if (el.clipFraming) el.clipFraming.value = clip.framing || 'cover';
      var cScale = ((clip.scaleX !== undefined ? clip.scaleX : (clip.scale || 1)) + (clip.scaleY !== undefined ? clip.scaleY : (clip.scale || 1))) * 0.5;
      var cScalePct = Math.max(20, Math.min(300, Math.round(cScale * 100)));
      var cRotDeg = Math.round((((clip.rotation || 0) % 360) + 540) % 360 - 180);
      if (el.clipScale) el.clipScale.value = String(cScalePct);
      if (el.clipScaleVal) el.clipScaleVal.textContent = cScalePct + '%';
      if (el.clipRot) el.clipRot.value = String(cRotDeg);
      if (el.clipRotVal) el.clipRotVal.textContent = cRotDeg + '°';
      if (el.transType) el.transType.value = clip.transition || 'none';
      if (el.transDur) el.transDur.value = String(clip.transDur || 0.5);
      if (el.transDurVal) el.transDurVal.textContent = (clip.transDur || 0.5).toFixed(1) + ' s';
    }

    // Canvas Background & Video Lock UI Sync
    var curBgMode = project.bgMode || 'solid';
    var curBgColor = String(project.bgColor || '#050811').toLowerCase();
    var curBgGrad = project.bgGradient || 'sunset';
    el.bgModeBtns.forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.veBgMode === curBgMode);
    });
    el.bgSwatchBtns.forEach(function (b) {
      b.classList.toggle('is-active', curBgMode === 'solid' && String(b.dataset.veBgSwatch || '').toLowerCase() === curBgColor);
    });
    if (el.canvasBgColor) el.canvasBgColor.value = /^#[0-9a-f]{6}$/i.test(curBgColor) ? curBgColor : '#050811';
    el.bgGradBtns.forEach(function (b) {
      b.classList.toggle('is-active', curBgMode === 'gradient' && b.dataset.veBgGrad === curBgGrad);
    });
    el.lockVideoBtns.forEach(function (b) {
      b.classList.toggle('is-locked', !!project.videoLocked);
      b.setAttribute('aria-pressed', project.videoLocked ? 'true' : 'false');
      b.textContent = project.videoLocked
        ? tr('ve_btn_unlock_video', '🔒 Unlock Video')
        : tr('ve_btn_lock_video', '🔓 Lock Video');
    });

    // Track 2 Panels (Text, Image / Logo & Stickers)
    var ov = getActiveOverlay();
    if (ov) {
      var ovIn = ov.animIn || ov.anim || 'none';
      var ovOut = ov.animOut || 'none';
      var ovScaleAvg = ((ov.scaleX !== undefined ? ov.scaleX : (ov.scale || 1)) + (ov.scaleY !== undefined ? ov.scaleY : (ov.scale || 1))) * 0.5;
      var ovScalePct = Math.max(20, Math.min(300, Math.round(ovScaleAvg * 100)));
      var ovRotDeg = Math.round((((ov.rotation || 0) % 360) + 540) % 360 - 180);
      var ovPosXPct = Math.max(4, Math.min(96, Math.round((ov.x !== undefined ? ov.x : 0.5) * 100)));
      var ovPosYPct = Math.max(4, Math.min(96, Math.round((ov.y !== undefined ? ov.y : 0.5) * 100)));

      if (el.textInput && ov.kind === 'text') el.textInput.value = ov.text || '';
      if (el.fontSelect && ov.font) el.fontSelect.value = ov.font;
      if (el.textFill1 && ov.fill1) el.textFill1.value = ov.fill1;
      if (el.textFill2 && ov.fill2) el.textFill2.value = ov.fill2;
      if (el.textStroke && ov.stroke) el.textStroke.value = ov.stroke;
      if (el.textBg && ov.bg) el.textBg.value = ov.bg;
      if (el.textAnim) el.textAnim.value = ovIn;
      if (el.textAnimOut) el.textAnimOut.value = ovOut;
      if (el.overlaySize) el.overlaySize.value = String(Math.round(ov.size || 72));
      if (el.overlaySizeVal) el.overlaySizeVal.textContent = Math.round(ov.size || 72) + ' px';
      if (el.overlayOpacity) el.overlayOpacity.value = String(Math.round(ov.opacity !== undefined ? ov.opacity : 100));
      if (el.overlayOpacityVal) el.overlayOpacityVal.textContent = Math.round(ov.opacity !== undefined ? ov.opacity : 100) + '%';
      if (el.textScale) el.textScale.value = String(ovScalePct);
      if (el.textScaleVal) el.textScaleVal.textContent = ovScalePct + '%';
      if (el.textRot) el.textRot.value = String(ovRotDeg);
      if (el.textRotVal) el.textRotVal.textContent = ovRotDeg + '°';
      if (el.textPosX) el.textPosX.value = String(ovPosXPct);
      if (el.textPosXVal) el.textPosXVal.textContent = ovPosXPct + '%';
      if (el.textPosY) el.textPosY.value = String(ovPosYPct);
      if (el.textPosYVal) el.textPosYVal.textContent = ovPosYPct + '%';

      var imgSizePx = Math.max(36, Math.min(640, Math.round(ov.size || 240)));
      var imgOpPct = Math.round(ov.opacity !== undefined ? ov.opacity : 100);
      var imgRadPct = Math.round(ov.borderRadius || 0);
      var imgShPx = Math.round(ov.shadowBlur || 0);
      if (el.imgSize) el.imgSize.value = String(imgSizePx);
      if (el.imgSizeVal) el.imgSizeVal.textContent = imgSizePx + ' px';
      if (el.imgOpacity) el.imgOpacity.value = String(imgOpPct);
      if (el.imgOpacityVal) el.imgOpacityVal.textContent = imgOpPct + '%';
      if (el.imgRadius) el.imgRadius.value = String(imgRadPct);
      if (el.imgRadiusVal) el.imgRadiusVal.textContent = imgRadPct + '%';
      if (el.imgShadow) el.imgShadow.value = String(imgShPx);
      if (el.imgShadowVal) el.imgShadowVal.textContent = imgShPx + ' px';
      if (el.imgScale) el.imgScale.value = String(ovScalePct);
      if (el.imgScaleVal) el.imgScaleVal.textContent = ovScalePct + '%';
      if (el.imgRot) el.imgRot.value = String(ovRotDeg);
      if (el.imgRotVal) el.imgRotVal.textContent = ovRotDeg + '°';
      if (el.imgPosX) el.imgPosX.value = String(ovPosXPct);
      if (el.imgPosXVal) el.imgPosXVal.textContent = ovPosXPct + '%';
      if (el.imgPosY) el.imgPosY.value = String(ovPosYPct);
      if (el.imgPosYVal) el.imgPosYVal.textContent = ovPosYPct + '%';
      if (el.imgBlend) el.imgBlend.value = ov.blendMode || 'source-over';
      if (el.imgAnim) el.imgAnim.value = ovIn;
      if (el.imgAnimOut) el.imgAnimOut.value = ovOut;

      if (el.stickerColor && ov.fill1) el.stickerColor.value = ov.fill1;
      if (el.stickerStroke && ov.stroke) el.stickerStroke.value = ov.stroke;
      if (el.stickerAnim) el.stickerAnim.value = ovIn;
      if (el.stickerAnimOut) el.stickerAnimOut.value = ovOut;
      if (el.stickerSize) el.stickerSize.value = String(Math.max(36, Math.min(480, Math.round(ov.size || 120))));
      if (el.stickerSizeVal) el.stickerSizeVal.textContent = Math.round(ov.size || 120) + ' px';
      if (el.stickerOpacity) el.stickerOpacity.value = String(Math.round(ov.opacity !== undefined ? ov.opacity : 100));
      if (el.stickerOpacityVal) el.stickerOpacityVal.textContent = Math.round(ov.opacity !== undefined ? ov.opacity : 100) + '%';
      if (el.stickerScale) el.stickerScale.value = String(ovScalePct);
      if (el.stickerScaleVal) el.stickerScaleVal.textContent = ovScalePct + '%';
      if (el.stickerRot) el.stickerRot.value = String(ovRotDeg);
      if (el.stickerRotVal) el.stickerRotVal.textContent = ovRotDeg + '°';
      if (el.stickerPosX) el.stickerPosX.value = String(ovPosXPct);
      if (el.stickerPosXVal) el.stickerPosXVal.textContent = ovPosXPct + '%';
      if (el.stickerPosY) el.stickerPosY.value = String(ovPosYPct);
      if (el.stickerPosYVal) el.stickerPosYVal.textContent = ovPosYPct + '%';
      if (el.stickerRadius) el.stickerRadius.value = String(Math.round(ov.borderRadius || 0));
      if (el.stickerRadiusVal) el.stickerRadiusVal.textContent = Math.round(ov.borderRadius || 0) + '%';
      if (el.stickerBlend) el.stickerBlend.value = ov.blendMode || 'source-over';
    }
    if (el.textStyleChips) {
      $$('.ve-chip', el.textStyleChips).forEach(function (c) {
        c.classList.toggle('is-active', !!(ov && ov.styleId === c.dataset.styleId));
      });
    }

    // VFX & Color Grading Panel (shows active timed VFX clip if selected, else global)
    var activeVc = selection.track === 4 ? getActiveVfxClip() : null;
    var shownVfxId = activeVc ? activeVc.vfxId : project.vfx;
    var shownVfxInt = activeVc ? (activeVc.intensity !== undefined ? activeVc.intensity : 75) : (project.vfxIntensity !== undefined ? project.vfxIntensity : 75);
    if (el.vfxChips) {
      $$('.ve-chip', el.vfxChips).forEach(function (c) {
        c.classList.toggle('is-active', shownVfxId === c.dataset.vfxId);
      });
    }
    if (el.vfxIntensity) { el.vfxIntensity.value = String(shownVfxInt); }
    if (el.vfxIntensityVal) { el.vfxIntensityVal.textContent = shownVfxInt + '%'; }
    if (el.filterChips) {
      $$('.ve-chip', el.filterChips).forEach(function (c) {
        c.classList.toggle('is-active', project.filterPreset === c.dataset.filterId);
      });
    }
    if (el.colBright) { el.colBright.value = String(project.bright); el.colBrightVal.textContent = project.bright + '%'; }
    if (el.colContrast) { el.colContrast.value = String(project.contrast); el.colContrastVal.textContent = project.contrast + '%'; }
    if (el.colSat) { el.colSat.value = String(project.sat); el.colSatVal.textContent = project.sat + '%'; }
    if (el.colSharpen) { el.colSharpen.value = String(project.sharpen); el.colSharpenVal.textContent = project.sharpen + '%'; }
    if (el.colVignette) { el.colVignette.value = String(project.vignette); el.colVignetteVal.textContent = project.vignette + '%'; }

    // Track 3 Audio Panel
    var activeAud = getActiveMusicClip();
    if (el.btnMuteAudioClip) {
      el.btnMuteAudioClip.disabled = !activeAud;
      el.btnMuteAudioClip.classList.toggle('is-active', !!(activeAud && activeAud.muted));
      el.btnMuteAudioClip.textContent = (activeAud && activeAud.muted)
        ? tr('ve_btn_unmute_clip', 'Unmute Clip')
        : tr('ve_btn_mute_clip', 'Mute Clip');
    }
    if (el.btnMuteVideo) el.btnMuteVideo.classList.toggle('is-active', project.videoMuted);
    if (el.btnClearAudio) el.btnClearAudio.disabled = project.musicClips.length === 0;
    if (el.musicTitle) el.musicTitle.textContent = activeAud ? activeAud.name : tr('ve_music_empty', 'No music or voiceover added');
    if (el.musicMeta) {
      el.musicMeta.textContent = activeAud
        ? (musicClipDur(activeAud).toFixed(1) + ' s' + (project.musicClips.length > 1 ? ' · #' + (project.musicClips.indexOf(activeAud) + 1) + '/' + project.musicClips.length : ''))
        : '--';
    }
    if (el.vidVol) { el.vidVol.value = String(project.videoVol); el.vidVolVal.textContent = project.videoVol + '%'; }
    if (activeAud) {
      if (el.musicVol) { el.musicVol.value = String(activeAud.volume); el.musicVolVal.textContent = activeAud.volume + '%'; }
      if (el.musicFadeIn) { el.musicFadeIn.value = String(activeAud.fadeIn); el.musicFadeInVal.textContent = activeAud.fadeIn.toFixed(1) + ' s'; }
      if (el.musicFadeOut) { el.musicFadeOut.value = String(activeAud.fadeOut); el.musicFadeOutVal.textContent = activeAud.fadeOut.toFixed(1) + ' s'; }
    } else {
      if (el.musicVolVal && el.musicVol) el.musicVolVal.textContent = el.musicVol.value + '%';
    }

    // Scissors, Zoom & Always-Visible Pan
    if (el.zoomSlider) el.zoomSlider.value = String(tlZoom);
    if (el.zoomReadout) el.zoomReadout.textContent = (tlZoom % 1 === 0 ? tlZoom.toFixed(0) : tlZoom.toFixed(1)) + 'x';
    if (el.panRow) el.panRow.classList.remove('hide');
    if (el.panSlider) el.panSlider.value = String(tlPan);
    if (el.btnScissors) {
      el.btnScissors.classList.toggle('is-active', scissorsMode);
      el.btnScissors.setAttribute('aria-pressed', scissorsMode ? 'true' : 'false');
    }
    if (el.btnMobScissors) {
      el.btnMobScissors.classList.toggle('is-active', scissorsMode);
      el.btnMobScissors.setAttribute('aria-pressed', scissorsMode ? 'true' : 'false');
    }
    if (el.tlStage) el.tlStage.classList.toggle('is-scissors', scissorsMode);

    // Preview Viewport Zoom & Pan
    applyPreviewTransform();

    syncFloatingContextBar();
    syncDrawerState();
    syncUndoButtons();
    syncPlayButtons();
  }

  function clampPreviewPan() {
    var scale = previewZoomMode === 'fit' ? 1 : previewZoomScale;
    if (previewZoomMode === 'fit' || scale <= 1.01 || !el.stageViewport || !el.stageCanvas) {
      previewPanX = 0;
      previewPanY = 0;
      return;
    }
    var vpRect = el.stageViewport.getBoundingClientRect();
    var cw = parseFloat(el.stageCanvas.style.width) || el.stageCanvas.offsetWidth || 320;
    var ch = parseFloat(el.stageCanvas.style.height) || el.stageCanvas.offsetHeight || 320;
    var scaledW = cw * scale;
    var scaledH = ch * scale;
    var maxPanX = scaledW > vpRect.width
      ? Math.round((scaledW - vpRect.width) * 0.5 + 24)
      : Math.round(Math.max(24, cw * (scale - 1) * 0.35));
    var maxPanY = scaledH > vpRect.height
      ? Math.round((scaledH - vpRect.height) * 0.5 + 24)
      : Math.round(Math.max(24, ch * (scale - 1) * 0.35));
    previewPanX = Math.max(-maxPanX, Math.min(maxPanX, previewPanX));
    previewPanY = Math.max(-maxPanY, Math.min(maxPanY, previewPanY));
  }

  function applyPreviewTransform() {
    var scale = previewZoomMode === 'fit' ? 1 : previewZoomScale;
    if (previewZoomMode === 'fit' || scale <= 1.01) {
      previewPanX = 0;
      previewPanY = 0;
      if (previewZoomMode === 'fit' && previewPanMode) previewPanMode = false;
    } else {
      clampPreviewPan();
    }
    if (el.stageCanvas) {
      el.stageCanvas.style.transform = previewZoomMode === 'fit' && previewPanX === 0 && previewPanY === 0
        ? 'none'
        : ('translate(' + previewPanX.toFixed(1) + 'px, ' + previewPanY.toFixed(1) + 'px) scale(' + scale.toFixed(3) + ')');
    }
    if (el.prevZoomSlider) {
      el.prevZoomSlider.value = String(scale);
    }
    if (el.prevZoomReadout) {
      el.prevZoomReadout.textContent = previewZoomMode === 'fit' ? tr('ve_prev_fit', 'Fit') : Math.round(scale * 100) + '%';
    }
    if (el.prevZoomPreset) {
      if (previewZoomMode === 'fit') {
        el.prevZoomPreset.value = 'fit';
      } else {
        var matched = ['0.5', '1', '1.5', '2'].find(function (v) { return Math.abs(Number(v) - scale) < 0.03; });
        el.prevZoomPreset.value = matched || '1';
      }
    }
    if (el.btnPrevPan) {
      el.btnPrevPan.classList.toggle('is-active', previewPanMode);
      el.btnPrevPan.setAttribute('aria-pressed', previewPanMode ? 'true' : 'false');
    }
    if (el.stageViewport) {
      el.stageViewport.classList.toggle('is-panning', previewPanMode);
    }
  }

  function setPreviewZoom(modeOrScale) {
    if (modeOrScale === 'fit') {
      previewZoomMode = 'fit';
      previewZoomScale = 1.0;
      previewPanX = 0;
      previewPanY = 0;
      previewPanMode = false;
    } else {
      previewZoomMode = 'custom';
      previewZoomScale = Math.max(0.5, Math.min(2.0, Math.round((Number(modeOrScale) || 1) * 20) / 20));
    }
    applyPreviewTransform();
  }

  function resetPreviewZoomPan() {
    previewZoomMode = 'fit';
    previewZoomScale = 1.0;
    previewPanX = 0;
    previewPanY = 0;
    previewPanMode = false;
    applyPreviewTransform();
  }

  function isNativeStageFullscreen() {
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement || null;
    return !!(el.monitorCard && fsEl === el.monitorCard);
  }

  function isStageExpanded() {
    return isNativeStageFullscreen() || !!(el.monitorCard && el.monitorCard.classList.contains('is-theater'));
  }

  function syncStageFullscreenButtonUI() {
    if (!el.btnFullscreen) return;
    var expanded = isStageExpanded();
    var lbl = expanded
      ? tr('ve_btn_exit_fullscreen', 'Exit Fullscreen (Esc / F)')
      : tr('ve_btn_fullscreen', 'Fullscreen / Theater Preview (F)');
    el.btnFullscreen.classList.toggle('is-active', expanded);
    el.btnFullscreen.setAttribute('aria-pressed', expanded ? 'true' : 'false');
    el.btnFullscreen.setAttribute('title', lbl);
    el.btnFullscreen.setAttribute('aria-label', lbl);
    el.btnFullscreen.textContent = expanded ? '✕' : '⛶';
  }

  function refreshExpandedStageLayout() {
    syncStageFullscreenButtonUI();
    fitStageCanvasToViewport();
    applyPreviewTransform();
    renderStage(playhead, true);
    if (!isStageExpanded()) {
      invalidateTimelineCache();
      renderTimeline();
    }
  }

  function closeOpenStudioOverlays() {
    if (drawerOpen) closeDrawer();
    if (el.shortcutsPopover && !el.shortcutsPopover.classList.contains('hide')) {
      el.shortcutsPopover.classList.add('hide');
      if (el.btnShortcuts) el.btnShortcuts.setAttribute('aria-expanded', 'false');
    }
    if (el.qualPopover && !el.qualPopover.classList.contains('hide')) {
      el.qualPopover.classList.add('hide');
      if (el.btnPlaybackQual) el.btnPlaybackQual.setAttribute('aria-expanded', 'false');
    }
  }

  function enterTheaterMode() {
    if (!el.monitorCard) return;
    el.monitorCard.classList.add('is-theater');
    refreshExpandedStageLayout();
    requestAnimationFrame(refreshExpandedStageLayout);
  }

  function exitStageFullscreen() {
    if (el.monitorCard) {
      el.monitorCard.classList.remove('is-theater');
    }
    if (isNativeStageFullscreen()) {
      var exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (typeof exitFn === 'function') {
        try {
          var res = exitFn.call(document);
          if (res && typeof res.catch === 'function') {
            res.catch(function () {});
          }
        } catch (_e) {}
      }
    }
    refreshExpandedStageLayout();
    requestAnimationFrame(refreshExpandedStageLayout);
  }

  function toggleStageFullscreen() {
    if (!el.monitorCard) return;
    if (isStageExpanded()) {
      exitStageFullscreen();
      return;
    }
    closeOpenStudioOverlays();
    var reqFn = el.monitorCard.requestFullscreen || el.monitorCard.webkitRequestFullscreen;
    if (typeof reqFn === 'function') {
      try {
        var res = reqFn.call(el.monitorCard);
        if (res && typeof res.then === 'function') {
          res.then(function () {
            if (el.monitorCard) el.monitorCard.classList.remove('is-theater');
            refreshExpandedStageLayout();
            requestAnimationFrame(refreshExpandedStageLayout);
          }).catch(function () {
            enterTheaterMode();
          });
          return;
        }
        setTimeout(function () {
          if (!isNativeStageFullscreen()) {
            enterTheaterMode();
          } else {
            refreshExpandedStageLayout();
          }
        }, 60);
        return;
      } catch (_e) {
        enterTheaterMode();
        return;
      }
    }
    enterTheaterMode();
  }

  function openWorkspace() {
    if (el.startScreen) el.startScreen.classList.add('hide');
    if (el.workspace) el.workspace.classList.remove('hide');
    syncDrawerState();
    renderRelinkBar();
    syncAllUI();
    requestAnimationFrame(function () {
      renderStage(playhead, true);
      renderTimeline();
    });
  }

  function closeStartModal() {
    openWorkspace();
  }

  function openStartModal() {
    stopPlayback();
    clearError();
    if (el.shortcutsPopover) el.shortcutsPopover.classList.add('hide');
    if (el.btnShortcuts) el.btnShortcuts.setAttribute('aria-expanded', 'false');
    el.startAspectPills.forEach(function (pill) {
      pill.classList.toggle('is-active', pill.dataset.veStartAspect === startAspect);
    });
    syncStartPickedLabel();
    renderRecentProjects();
    if (el.startScreen) el.startScreen.classList.remove('hide');
  }

  function syncStartPickedLabel() {
    if (!el.startPickedLabel) return;
    if (!pendingStartFiles.length) {
      el.startPickedLabel.textContent = tr('ve_start_no_media', 'Blank timeline');
    } else if (pendingStartFiles.length === 1) {
      el.startPickedLabel.textContent = tr('ve_files_picked_one', '1 file ready') + ' — ' + String(pendingStartFiles[0].name || '').slice(0, 28);
    } else {
      el.startPickedLabel.textContent = pendingStartFiles.length + ' ' + tr('ve_files_picked_many', 'files ready');
    }
  }

  function startBlankProject() {
    clearError();
    cleanupAllMemory();
    var filesToImport = pendingStartFiles.slice();
    pendingStartFiles = [];
    syncStartPickedLabel();
    activeRecentId = nextId('recent');

    project = {
      aspect: ASPECT_SPECS[startAspect] ? startAspect : '9:16',
      safeZones: 'off',
      bgMode: 'solid',
      bgColor: '#050811',
      bgGradient: 'sunset',
      videoLocked: false,
      clips: [],
      overlays: [],
      vfxClips: [],
      musicClips: [],
      videoVol: 100,
      videoMuted: false,
      vfx: 'none',
      vfxIntensity: 75,
      filterPreset: 'normal',
      bright: 100,
      contrast: 100,
      sat: 100,
      sharpen: 0,
      vignette: 0
    };
    selection = { track: 1, id: null };
    gizmoVisible = false;
    closeDrawer();
    playhead = 0;
    tlZoom = 1;
    tlPan = 0;
    resetPreviewZoomPan();
    scissorsMode = false;
    scissorsHover = null;
    undoStack.length = 0;
    redoStack.length = 0;
    openWorkspace();

    if (filesToImport.length) {
      handleUnifiedStartFiles(filesToImport);
    }
  }

  function resetProject() {
    stopPlayback();
    openStartModal();
  }

  /* ============================================================================
     PROJECT PERSISTENCE (.VPROJ SAVE / LOAD + PROTOTYPE POLLUTION GUARD + RELINK)
     ============================================================================ */
  function sanitizeJsonSafe(val, depth) {
    if (depth > 16) return null;
    if (val === null || val === undefined) return null;
    var t = typeof val;
    if (t === 'boolean') return val;
    if (t === 'number') return Number.isFinite(val) ? val : 0;
    if (t === 'string') return val.length > 24 * 1024 * 1024 ? val.slice(0, 24 * 1024 * 1024) : val;
    if (Array.isArray(val)) {
      var arr = [];
      for (var i = 0; i < Math.min(val.length, 400); i++) {
        arr.push(sanitizeJsonSafe(val[i], depth + 1));
      }
      return arr;
    }
    if (t === 'object') {
      var out = {};
      var keys = Object.keys(val);
      for (var j = 0; j < Math.min(keys.length, 200); j++) {
        var k = keys[j];
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        Object.defineProperty(out, k, {
          value: sanitizeJsonSafe(val[k], depth + 1),
          writable: true,
          enumerable: true,
          configurable: true
        });
      }
      return out;
    }
    return null;
  }

  function clampNum(v, min, max, fallback) {
    var n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function pickEnum(v, allowed, fallback) {
    return typeof v === 'string' && allowed.indexOf(v) !== -1 ? v : fallback;
  }

  function isSafeImageDataUrl(s) {
    if (typeof s !== 'string' || s.length > 18 * 1024 * 1024) return false;
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s);
  }

  function renderRelinkBar() {
    if (!el.relinkBar) return;
    while (el.relinkBar.firstChild) el.relinkBar.removeChild(el.relinkBar.firstChild);

    var missingNames = [];
    mediaSources.forEach(function (src) {
      if (src.needsRelink && src.name) missingNames.push(src.name);
    });
    for (var mi = 0; mi < project.musicClips.length; mi++) {
      if (project.musicClips[mi].needsRelink && project.musicClips[mi].name) {
        missingNames.push(project.musicClips[mi].name);
      }
    }

    if (!missingNames.length) {
      el.relinkBar.classList.add('hide');
      return;
    }

    var uniqueNames = Array.from(new Set(missingNames));
    var infoSpan = document.createElement('span');
    infoSpan.textContent = tr('ve_relink_notice', 'Local media files need relinking to play/export:') + ' ' +
      uniqueNames.slice(0, 3).join(', ') + (uniqueNames.length > 3 ? ' (+' + (uniqueNames.length - 3) + ')' : '');

    var actDiv = document.createElement('div');
    actDiv.className = 've-relink-actions';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-sm';
    btn.textContent = tr('ve_relink_btn', 'Relink Media');
    btn.addEventListener('click', function () {
      if (el.relinkInput) el.relinkInput.click();
    });

    actDiv.appendChild(btn);
    el.relinkBar.appendChild(infoSpan);
    el.relinkBar.appendChild(actDiv);
    el.relinkBar.classList.remove('hide');
  }

  async function relinkMediaFiles(fileList) {
    if (!fileList || !fileList.length) return;
    clearError();
    var files = Array.prototype.slice.call(fileList);
    var relinkedCount = 0;

    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var fnameLower = file.name.toLowerCase();
      var ext = (file.name.split('.').pop() || '').toLowerCase();
      var isVid = isVideoFile(file);
      var isAud = file.type.indexOf('audio/') === 0 || ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'webm'].indexOf(ext) !== -1;
      var isSvg = file.type === 'image/svg+xml' || ext === 'svg';
      var isImg = !isSvg && (file.type.indexOf('image/') === 0 || ['png', 'jpg', 'jpeg', 'webp', 'gif'].indexOf(ext) !== -1);

      var matchedSrc = null;
      mediaSources.forEach(function (src) {
        if (!matchedSrc && src.needsRelink && src.name && src.name.toLowerCase() === fnameLower) {
          matchedSrc = src;
        }
      });
      if (!matchedSrc && files.length === 1) {
        mediaSources.forEach(function (src) {
          if (!matchedSrc && src.needsRelink && ((src.kind === 'video' && isVid) || (src.kind === 'image' && (isImg || isSvg)))) {
            matchedSrc = src;
          }
        });
      }

      if (matchedSrc) {
        try {
          if (matchedSrc.kind === 'video' && isVid) {
            var newVidSrc = await createVideoSource(file);
            if (newVidSrc.duration > MAX_TIMELINE_SEC + 0.05) {
              disposeSourceMemory(newVidSrc);
              showError(tr('ve.err.durationExceeded', 'This video is longer than 5 minutes. Please choose a clip that is 5 minutes or shorter.'));
              continue;
            }
            unloadSourceProxy(matchedSrc);
            clearSourceLastFrameCache(matchedSrc);
            if (matchedSrc.videoEl) unloadVideoEl(matchedSrc.videoEl);
            if (matchedSrc.url) revokeObjectUrl(matchedSrc.url);
            matchedSrc.url = newVidSrc.url;
            matchedSrc.videoEl = newVidSrc.videoEl;
            matchedSrc.proxyUrl = '';
            matchedSrc.proxyVideoEl = null;
            matchedSrc.proxyCancelled = false;
            matchedSrc.lastFrameCanvas = null;
            matchedSrc.audioBuffer = null;
            matchedSrc.peaks = null;
            matchedSrc.width = newVidSrc.width;
            matchedSrc.height = newVidSrc.height;
            matchedSrc.duration = newVidSrc.duration;
            matchedSrc.needsRelink = false;
            maybeBuildVideoProxy(matchedSrc);
            var linkedAuds = project.musicClips.filter(function (mc) {
              return mc.needsRelink && (mc.sourceVideoId === matchedSrc.id || (mc.name && mc.name.toLowerCase() === fnameLower));
            });
            for (var li = 0; li < linkedAuds.length; li++) {
              var lmc = linkedAuds[li];
              var s0 = lmc.srcClipStart || 0;
              var s1 = lmc.srcClipEnd > s0 ? lmc.srcClipEnd : Math.min(newVidSrc.duration, s0 + Math.max(MIN_CLIP_DUR, lmc.srcEnd));
              var segBuf = await extractSegmentAudioBuffer(file, s0, s1);
              if (segBuf) {
                lmc.buffer = segBuf;
                lmc.peaks = extractPeaks(segBuf, 240);
                lmc.srcEnd = Math.min(segBuf.duration, Math.max(MIN_CLIP_DUR, lmc.srcEnd));
                lmc.needsRelink = false;
              }
            }
            relinkedCount++;
            continue;
          } else if (matchedSrc.kind === 'image' && (isImg || isSvg)) {
            var newImgSrc = await createImageSource(file, isSvg);
            matchedSrc.url = newImgSrc.url;
            matchedSrc.dataUrl = newImgSrc.dataUrl;
            matchedSrc.imgEl = newImgSrc.imgEl;
            matchedSrc.width = newImgSrc.width;
            matchedSrc.height = newImgSrc.height;
            matchedSrc.needsRelink = false;
            relinkedCount++;
            continue;
          }
        } catch (err) {
          showError(tr('ve_err_decode', 'Unable to open this video or image format. Please use a standard MP4, MOV, or WebM file.'));
          continue;
        }
      }

      if (isAud) {
        var matchingAuds = project.musicClips.filter(function (m) {
          return m.needsRelink && m.name && m.name.toLowerCase() === fnameLower;
        });
        if (!matchingAuds.length && files.length === 1) {
          var firstMissing = project.musicClips.find(function (m) { return m.needsRelink; });
          if (firstMissing) matchingAuds = [firstMissing];
        }
        if (matchingAuds.length) {
          try {
            var ctx = ensureAudioCtx();
            if (ctx) {
              var ab = await file.arrayBuffer();
              var buf = await ctx.decodeAudioData(ab.slice(0));
              var pks = extractPeaks(buf, 240);
              matchingAuds.forEach(function (mc) {
                mc.buffer = buf;
                mc.peaks = pks;
                mc.srcEnd = Math.min(buf.duration, Math.max(MIN_CLIP_DUR, mc.srcEnd));
                mc.needsRelink = false;
              });
              relinkedCount++;
            }
          } catch (_e) {
            showError(tr('ve_err_decode', 'Unable to open this audio file. Please try MP3, WAV, or M4A.'));
          }
        }
      }
    }

    if (relinkedCount > 0) {
      invalidateTimelineCache();
      renderRelinkBar();
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      showToast(tr('ve_relink_ok', 'Media relinked cleanly!'), 'ok');
    }
  }

  function buildProjectPayload(embedDataUrlLimit) {
    var sourcesList = [];
    mediaSources.forEach(function (src) {
      var includeDataUrl = src.kind === 'image' && isSafeImageDataUrl(src.dataUrl) &&
        (!embedDataUrlLimit || src.dataUrl.length <= embedDataUrlLimit);
      sourcesList.push({
        id: String(src.id),
        kind: src.kind === 'demo' ? 'demo' : (src.kind === 'image' ? 'image' : 'video'),
        name: String(src.name || 'media').slice(0, 120),
        demoTheme: src.demoTheme ? String(src.demoTheme) : '',
        width: Math.max(2, Math.round(src.width || 1080)),
        height: Math.max(2, Math.round(src.height || 1920)),
        duration: Number(src.duration) || 5,
        dataUrl: includeDataUrl ? src.dataUrl : ''
      });
    });

    return {
      version: 1,
      app: 'imgsfix-video-studio',
      savedAt: new Date().toISOString(),
      sources: sourcesList,
      project: {
        aspect: project.aspect,
        safeZones: normalizeSafeZonesMode(project.safeZones),
        bgMode: project.bgMode || 'solid',
        bgColor: project.bgColor || '#050811',
        bgGradient: project.bgGradient || 'sunset',
        videoLocked: !!project.videoLocked,
        videoVol: Math.round(project.videoVol),
        videoMuted: !!project.videoMuted,
        vfx: project.vfx || 'none',
        vfxIntensity: Math.round(project.vfxIntensity !== undefined ? project.vfxIntensity : 75),
        filterPreset: project.filterPreset || 'normal',
        bright: Math.round(project.bright),
        contrast: Math.round(project.contrast),
        sat: Math.round(project.sat),
        sharpen: Math.round(project.sharpen),
        vignette: Math.round(project.vignette),
        clips: project.clips.map(function (c) {
          return {
            id: c.id, sourceId: c.sourceId, label: c.label, kind: c.kind,
            startTime: c.startTime, srcStart: c.srcStart, srcEnd: c.srcEnd,
            speed: c.speed, framing: c.framing, posX: c.posX, posY: c.posY,
            scale: c.scale, scaleX: c.scaleX !== undefined ? c.scaleX : (c.scale || 1),
            scaleY: c.scaleY !== undefined ? c.scaleY : (c.scale || 1),
            rotation: c.rotation || 0, flipH: !!c.flipH, flipV: !!c.flipV,
            audioSeparated: !!c.audioSeparated, linkedAudioId: c.linkedAudioId || '',
            transition: c.transition || 'none', transDur: c.transDur || 0.4
          };
        }),
        overlays: project.overlays.map(function (o) {
          return Object.assign({}, o);
        }),
        vfxClips: project.vfxClips.map(function (v) {
          return Object.assign({}, v);
        }),
        musicClips: project.musicClips.map(function (m) {
          return {
            id: m.id, name: m.name, linkedClipId: m.linkedClipId || '', sourceVideoId: m.sourceVideoId || '',
            srcClipStart: m.srcClipStart || 0, srcClipEnd: m.srcClipEnd || 0,
            srcStart: m.srcStart, srcEnd: m.srcEnd,
            offset: m.offset, rate: musicClipRate(m), volume: m.volume, fadeIn: m.fadeIn, fadeOut: m.fadeOut,
            muted: !!m.muted
          };
        })
      }
    };
  }

  function readRecentProjectsList() {
    try {
      var raw = localStorage.getItem(RECENT_STORAGE_KEY);
      if (!raw) return [];
      var parsed = sanitizeJsonSafe(JSON.parse(raw), 0);
      if (!Array.isArray(parsed)) return [];
      var valid = [];
      for (var i = 0; i < Math.min(parsed.length, MAX_RECENT_PROJECTS); i++) {
        var item = parsed[i];
        if (!item || typeof item !== 'object' || !item.payload || item.payload.app !== 'imgsfix-video-studio') continue;
        valid.push({
          id: typeof item.id === 'string' ? item.id.slice(0, 64) : nextId('recent'),
          name: typeof item.name === 'string' ? item.name.slice(0, 80) : tr('ve_recent_default_name', 'Studio Reel'),
          aspect: pickEnum(item.aspect, ['9:16', '16:9', '1:1', '4:5'], '9:16'),
          clipCount: clampNum(item.clipCount, 0, 200, 0),
          duration: clampNum(item.duration, 0, MAX_TIMELINE_SEC, 0),
          savedAt: typeof item.savedAt === 'string' ? item.savedAt.slice(0, 40) : '',
          payload: item.payload
        });
      }
      return valid;
    } catch (_e) {
      return [];
    }
  }

  function writeRecentProjectsList(list) {
    try {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_RECENT_PROJECTS)));
      return true;
    } catch (_e) {
      // Fallback: strip embedded image dataUrls so localStorage quota still preserves timeline edits
      try {
        var slim = list.slice(0, 3).map(function (entry) {
          var clonePayload = sanitizeJsonSafe(entry.payload, 0);
          if (clonePayload && Array.isArray(clonePayload.sources)) {
            clonePayload.sources.forEach(function (s) { if (s) s.dataUrl = ''; });
          }
          return Object.assign({}, entry, { payload: clonePayload });
        });
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(slim));
        return true;
      } catch (_e2) {
        return false;
      }
    }
  }

  function deriveRecentProjectName() {
    if (project.clips.length && project.clips[0].label) {
      return String(project.clips[0].label).replace(/\.[^/.]+$/, '').slice(0, 60);
    }
    if (project.overlays.length) {
      var firstTxt = project.overlays.find(function (o) { return o.kind === 'text' && o.text; });
      if (firstTxt) return String(firstTxt.text).slice(0, 60);
    }
    return tr('ve_recent_default_name', 'Studio Reel');
  }

  function saveCurrentProjectToRecent() {
    if (!project.clips.length && !project.overlays.length && !project.vfxClips.length && !project.musicClips.length) {
      return;
    }
    if (!activeRecentId) activeRecentId = nextId('recent');
    var payload = buildProjectPayload(320 * 1024);
    var entry = {
      id: activeRecentId,
      name: deriveRecentProjectName(),
      aspect: project.aspect || '9:16',
      clipCount: project.clips.length + project.overlays.length,
      duration: Math.round(getTotalDuration() * 10) / 10,
      savedAt: new Date().toISOString(),
      payload: payload
    };
    var list = readRecentProjectsList().filter(function (it) { return it.id !== entry.id; });
    list.unshift(entry);
    writeRecentProjectsList(list.slice(0, MAX_RECENT_PROJECTS));
    renderRecentProjects();
  }

  function scheduleRecentSave() {
    if (recentSaveTimer) clearTimeout(recentSaveTimer);
    recentSaveTimer = setTimeout(function () {
      recentSaveTimer = 0;
      saveCurrentProjectToRecent();
    }, 650);
  }

  function deleteRecentProject(id) {
    var nextList = readRecentProjectsList().filter(function (it) { return it.id !== id; });
    writeRecentProjectsList(nextList);
    renderRecentProjects();
  }

  function renderRecentProjects() {
    if (!el.recentList) return;
    while (el.recentList.firstChild) el.recentList.removeChild(el.recentList.firstChild);
    var list = readRecentProjectsList();
    if (!list.length) {
      var emptyDiv = document.createElement('div');
      emptyDiv.className = 'recent-projects-empty';
      emptyDiv.textContent = tr('ve_recent_empty', 'No recent projects saved yet.');
      el.recentList.appendChild(emptyDiv);
      return;
    }

    list.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'recent-proj-row';

      var top = document.createElement('div');
      top.className = 'recent-proj-top';

      var nameEl = document.createElement('span');
      nameEl.className = 'recent-proj-name';
      nameEl.textContent = item.name || tr('ve_recent_default_name', 'Studio Reel');

      var dimsEl = document.createElement('span');
      dimsEl.className = 'recent-proj-dims';
      dimsEl.setAttribute('dir', 'ltr');
      dimsEl.textContent = item.aspect || '9:16';

      top.appendChild(nameEl);
      top.appendChild(dimsEl);

      var datesEl = document.createElement('div');
      datesEl.className = 'recent-proj-dates';

      var metaSpan = document.createElement('span');
      metaSpan.textContent = String(item.clipCount || 0) + ' ' + tr('ve_recent_clips', 'clips') + ' · ' + formatTC(item.duration || 0);
      datesEl.appendChild(metaSpan);

      if (item.savedAt) {
        var dt = new Date(item.savedAt);
        if (!isNaN(dt.getTime())) {
          var timeSpan = document.createElement('span');
          timeSpan.textContent = dt.toLocaleString(isArabicLang() ? 'ar' : 'en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          datesEl.appendChild(timeSpan);
        }
      }

      var acts = document.createElement('div');
      acts.className = 'recent-proj-actions';

      var openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'recent-proj-btn primary';
      openBtn.textContent = tr('ve_recent_open', 'Open');
      openBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        activeRecentId = item.id;
        applyParsedProject(item.payload, 've_recent_opened', 'Recent studio session restored!');
      });

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'recent-proj-btn danger';
      delBtn.textContent = tr('ve_recent_del', 'Delete');
      delBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        deleteRecentProject(item.id);
      });

      acts.appendChild(openBtn);
      acts.appendChild(delBtn);

      row.appendChild(top);
      row.appendChild(datesEl);
      row.appendChild(acts);
      el.recentList.appendChild(row);
    });
  }

  function saveProjectFile() {
    var payload = buildProjectPayload(0);
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var fname = 'imgsfix_project_' + project.aspect.replace(':', 'x') + '.vproj';
    triggerDownload(blob, fname);
    saveCurrentProjectToRecent();
    showToast(tr('ve_proj_saved', 'Project (.vproj) saved locally!'), 'ok');
  }

  async function applyParsedProject(parsedRaw, toastKey, toastFallback) {
    var parsed = sanitizeJsonSafe(parsedRaw, 0);
    if (!parsed || typeof parsed !== 'object' || parsed.app !== 'imgsfix-video-studio' || !parsed.project) {
      showError(tr('ve_err_vproj', 'Invalid or corrupted .vproj project file.'));
      return false;
    }

    var pData = parsed.project;
    var validAspects = ['9:16', '16:9', '1:1', '4:5'];
    var validFramings = ['cover', 'contain', 'zoom'];
    var validTrans = ['none', 'dissolve', 'slide', 'zoom', 'flash', 'wipe'];
    var validVfxIds = VFX_PRESETS.map(function (v) { return v.id; });
    var validFilterIds = COLOR_PRESETS.map(function (f) { return f.id; });
    var validAnims = ['none', 'fade', 'pop', 'bounce', 'slide', 'typewriter'];
    var validBlends = ['source-over', 'screen', 'multiply', 'overlay', 'lighten'];
    var validBgModes = ['none', 'pill', 'slant', 'soft'];

    var newSources = new Map();
    var srcList = Array.isArray(parsed.sources) ? parsed.sources : [];
    for (var si = 0; si < srcList.length; si++) {
      var rs = srcList[si];
      if (!rs || typeof rs !== 'object' || typeof rs.id !== 'string') continue;
      var sKind = rs.kind === 'demo' ? 'demo' : (rs.kind === 'image' ? 'image' : 'video');
      var sEntry = {
        id: rs.id.slice(0, 48),
        kind: sKind,
        demoTheme: typeof rs.demoTheme === 'string' ? rs.demoTheme.slice(0, 24) : 'neon',
        name: typeof rs.name === 'string' ? rs.name.slice(0, 120) : 'Media',
        url: '',
        dataUrl: '',
        videoEl: null,
        imgEl: null,
        audioBuffer: null,
        peaks: null,
        width: clampNum(rs.width, 2, 4096, 1080),
        height: clampNum(rs.height, 2, 4096, 1920),
        duration: clampNum(rs.duration, 0.25, MAX_SOURCE_DURATION_SEC, 5),
        needsRelink: sKind !== 'demo'
      };
      if (sKind === 'image' && isSafeImageDataUrl(rs.dataUrl)) {
        sEntry.dataUrl = rs.dataUrl;
        sEntry.needsRelink = false;
        sEntry.imgEl = await new Promise(function (resolve) {
          var im = new Image();
          im.onload = function () { resolve(im); };
          im.onerror = function () { sEntry.needsRelink = true; resolve(null); };
          im.src = rs.dataUrl;
        });
      }
      newSources.set(sEntry.id, sEntry);
    }

    var rawClips = Array.isArray(pData.clips) ? pData.clips : [];
    var cleanClips = [];
    for (var ci = 0; ci < rawClips.length; ci++) {
      var rc = rawClips[ci];
      if (!rc || typeof rc !== 'object' || typeof rc.sourceId !== 'string' || !newSources.has(rc.sourceId)) continue;
      var sStart = clampNum(rc.srcStart, 0, MAX_SOURCE_DURATION_SEC, 0);
      var sEnd = clampNum(rc.srcEnd, sStart + MIN_CLIP_DUR, Math.min(MAX_SOURCE_DURATION_SEC, sStart + MAX_TIMELINE_SEC), sStart + 3);
      cleanClips.push({
        id: typeof rc.id === 'string' ? rc.id.slice(0, 48) : nextId('clip'),
        sourceId: rc.sourceId,
        label: typeof rc.label === 'string' ? rc.label.slice(0, 80) : 'Clip',
        kind: rc.kind === 'demo' ? 'demo' : (rc.kind === 'image' ? 'image' : 'video'),
        startTime: clampNum(rc.startTime, 0, MAX_TIMELINE_SEC, 0),
        srcStart: sStart,
        srcEnd: sEnd,
        speed: clampNum(rc.speed, 0.25, 3.0, 1.0),
        framing: pickEnum(rc.framing, validFramings, 'cover'),
        posX: clampNum(rc.posX, -0.5, 1.5, 0.5),
        posY: clampNum(rc.posY, -0.5, 1.5, 0.5),
        scale: clampNum(rc.scale, 0.2, 4.0, 1.0),
        scaleX: clampNum(rc.scaleX, 0.2, 4.0, clampNum(rc.scale, 0.2, 4.0, 1.0)),
        scaleY: clampNum(rc.scaleY, 0.2, 4.0, clampNum(rc.scale, 0.2, 4.0, 1.0)),
        rotation: clampNum(rc.rotation, -360, 360, 0),
        flipH: !!rc.flipH,
        flipV: !!rc.flipV,
        audioSeparated: !!rc.audioSeparated,
        linkedAudioId: typeof rc.linkedAudioId === 'string' ? rc.linkedAudioId.slice(0, 48) : '',
        transition: pickEnum(rc.transition, validTrans, 'none'),
        transDur: clampNum(rc.transDur, 0.1, 1.5, 0.4)
      });
    }

    var rawOvs = Array.isArray(pData.overlays) ? pData.overlays : [];
    var validOutAnims = ['none', 'fade', 'pop', 'slide'];
    var cleanOvs = [];
    for (var oi = 0; oi < rawOvs.length; oi++) {
      var ro = rawOvs[oi];
      if (!ro || typeof ro !== 'object') continue;
      var oKind = pickEnum(ro.kind, ['text', 'image', 'video', 'shape', 'sticker'], 'text');
      var oStart = clampNum(ro.startTime, 0, MAX_TIMELINE_SEC - MIN_OVERLAY_DUR, 0);
      var oEnd = clampNum(ro.endTime, oStart + MIN_OVERLAY_DUR, MAX_TIMELINE_SEC, oStart + 3);
      var ovInAnim = pickEnum(ro.animIn || ro.anim, validAnims, 'none');
      var ovOutAnim = pickEnum(ro.animOut, validOutAnims, 'none');
      var ovClean = {
        id: typeof ro.id === 'string' ? ro.id.slice(0, 48) : nextId('ov'),
        kind: oKind,
        sourceId: (typeof ro.sourceId === 'string' && newSources.has(ro.sourceId)) ? ro.sourceId : undefined,
        stickerId: typeof ro.stickerId === 'string' ? ro.stickerId.slice(0, 40) : undefined,
        glyph: typeof ro.glyph === 'string' ? ro.glyph.slice(0, 24) : undefined,
        label: typeof ro.label === 'string' ? ro.label.slice(0, 80) : undefined,
        text: typeof ro.text === 'string' ? ro.text.slice(0, 240) : '',
        font: typeof ro.font === 'string' ? ro.font.slice(0, 60) : 'Cairo',
        styleId: typeof ro.styleId === 'string' ? ro.styleId.slice(0, 24) : 'hook',
        fill1: typeof ro.fill1 === 'string' && /^#[0-9a-f]{3,8}$/i.test(ro.fill1) ? ro.fill1 : '#ffffff',
        fill2: typeof ro.fill2 === 'string' && /^#[0-9a-f]{3,8}$/i.test(ro.fill2) ? ro.fill2 : '#fde047',
        grad: !!ro.grad,
        stroke: typeof ro.stroke === 'string' && /^#[0-9a-f]{3,8}$/i.test(ro.stroke) ? ro.stroke : '#000000',
        strokeW: clampNum(ro.strokeW, 0, 24, 6),
        bgMode: pickEnum(ro.bgMode, validBgModes, 'none'),
        bg: typeof ro.bg === 'string' && /^#[0-9a-f]{3,8}$/i.test(ro.bg) ? ro.bg : '#2563eb',
        shadow: !!ro.shadow,
        shadow3d: !!ro.shadow3d,
        glow: typeof ro.glow === 'string' && /^#[0-9a-f]{3,8}$/i.test(ro.glow) ? ro.glow : '',
        anim: ovInAnim,
        animIn: ovInAnim,
        animOut: ovOutAnim,
        size: clampNum(ro.size, 20, 640, 72),
        opacity: clampNum(ro.opacity, 10, 100, 100),
        borderRadius: clampNum(ro.borderRadius, 0, 50, 0),
        shadowBlur: clampNum(ro.shadowBlur, 0, 40, 0),
        blendMode: pickEnum(ro.blendMode, validBlends, 'source-over'),
        srcStart: clampNum(ro.srcStart, 0, MAX_TIMELINE_SEC, 0),
        x: clampNum(ro.x, 0.02, 0.98, 0.5),
        y: clampNum(ro.y, 0.02, 0.98, 0.5),
        scale: clampNum(ro.scale, 0.2, 4.0, 1.0),
        scaleX: clampNum(ro.scaleX, 0.2, 4.0, clampNum(ro.scale, 0.2, 4.0, 1.0)),
        scaleY: clampNum(ro.scaleY, 0.2, 4.0, clampNum(ro.scale, 0.2, 4.0, 1.0)),
        rotation: clampNum(ro.rotation, -360, 360, 0),
        startTime: oStart,
        endTime: oEnd
      };
      cleanOvs.push(ovClean);
    }

    var rawVfx = Array.isArray(pData.vfxClips) ? pData.vfxClips : [];
    var cleanVfx = [];
    for (var vi = 0; vi < rawVfx.length; vi++) {
      var rv = rawVfx[vi];
      if (!rv || typeof rv !== 'object') continue;
      var vSt = clampNum(rv.startTime, 0, MAX_TIMELINE_SEC - MIN_OVERLAY_DUR, 0);
      var vEn = clampNum(rv.endTime, vSt + MIN_OVERLAY_DUR, MAX_TIMELINE_SEC, vSt + 2.5);
      cleanVfx.push({
        id: typeof rv.id === 'string' ? rv.id.slice(0, 48) : nextId('vfx'),
        vfxId: pickEnum(rv.vfxId, validVfxIds, 'shake'),
        label: typeof rv.label === 'string' ? rv.label.slice(0, 60) : 'VFX',
        intensity: clampNum(rv.intensity, 10, 100, 75),
        startTime: vSt,
        endTime: vEn
      });
    }

    var hasDemoAudio = false;
    newSources.forEach(function (s) { if (s.kind === 'demo') hasDemoAudio = true; });

    var rawMusic = Array.isArray(pData.musicClips) ? pData.musicClips : [];
    var cleanMusic = [];
    for (var mi = 0; mi < rawMusic.length; mi++) {
      var rm = rawMusic[mi];
      if (!rm || typeof rm !== 'object') continue;
      var mSt = clampNum(rm.srcStart, 0, MAX_TIMELINE_SEC, 0);
      var mEn = clampNum(rm.srcEnd, mSt + MIN_CLIP_DUR, MAX_TIMELINE_SEC, mSt + 5);
      var isSynthBeat = hasDemoAudio && rm.name === 'Demo_Beat_120BPM.wav';
      var synthBuf = isSynthBeat ? createSynthBeatBuffer() : null;
      cleanMusic.push({
        id: typeof rm.id === 'string' ? rm.id.slice(0, 48) : nextId('aud'),
        name: typeof rm.name === 'string' ? rm.name.slice(0, 120) : 'Audio Track',
        linkedClipId: typeof rm.linkedClipId === 'string' ? rm.linkedClipId.slice(0, 48) : '',
        sourceVideoId: typeof rm.sourceVideoId === 'string' ? rm.sourceVideoId.slice(0, 48) : '',
        srcClipStart: clampNum(rm.srcClipStart, 0, MAX_SOURCE_DURATION_SEC, 0),
        srcClipEnd: clampNum(rm.srcClipEnd, 0, MAX_SOURCE_DURATION_SEC, 0),
        buffer: synthBuf,
        peaks: synthBuf ? extractPeaks(synthBuf, 200) : null,
        needsRelink: !isSynthBeat,
        srcStart: mSt,
        srcEnd: mEn,
        offset: clampNum(rm.offset, 0, MAX_TIMELINE_SEC, 0),
        rate: clampNum(rm.rate, 0.25, 3.0, 1.0),
        volume: clampNum(rm.volume, 0, 200, 65),
        fadeIn: clampNum(rm.fadeIn, 0, 8, 1.0),
        fadeOut: clampNum(rm.fadeOut, 0, 8, 1.5),
        muted: !!rm.muted
      });
    }

    cleanupAllMemory();
    newSources.forEach(function (val, key) { mediaSources.set(key, val); });

    var validCanvasBgModes = ['solid', 'gradient', 'blur'];
    var validCanvasGrads = Object.keys(BG_GRADIENTS);
    project = {
      aspect: pickEnum(pData.aspect, validAspects, '9:16'),
      safeZones: normalizeSafeZonesMode(pData.safeZones),
      bgMode: pickEnum(pData.bgMode, validCanvasBgModes, 'solid'),
      bgColor: (typeof pData.bgColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(pData.bgColor)) ? pData.bgColor : '#050811',
      bgGradient: pickEnum(pData.bgGradient, validCanvasGrads, 'sunset'),
      videoLocked: !!pData.videoLocked,
      clips: cleanClips,
      overlays: cleanOvs,
      vfxClips: cleanVfx,
      musicClips: cleanMusic,
      videoVol: clampNum(pData.videoVol, 0, 100, 100),
      videoMuted: !!pData.videoMuted,
      vfx: pickEnum(pData.vfx, validVfxIds, 'none'),
      vfxIntensity: clampNum(pData.vfxIntensity, 10, 100, 75),
      filterPreset: pickEnum(pData.filterPreset, validFilterIds, 'normal'),
      bright: clampNum(pData.bright, 50, 160, 100),
      contrast: clampNum(pData.contrast, 50, 170, 100),
      sat: clampNum(pData.sat, 0, 200, 100),
      sharpen: clampNum(pData.sharpen, 0, 100, 0),
      vignette: clampNum(pData.vignette, 0, 100, 0)
    };

    selection = { track: 1, id: project.clips[0] ? project.clips[0].id : null };
    gizmoVisible = false;
    closeDrawer();
    playhead = 0;
    tlZoom = 1;
    tlPan = 0;
    resetPreviewZoomPan();
    scissorsMode = false;
    scissorsHover = null;
    undoStack.length = 0;
    redoStack.length = 0;
    invalidateTimelineCache();
    openWorkspace();
    showToast(tr(toastKey || 've_proj_loaded', toastFallback || 'Project (.vproj) loaded cleanly!'), 'ok');
    return true;
  }

  async function openProjectFile(file) {
    if (!file) return;
    clearError();
    if (file.size > MAX_VPROJ_BYTES) {
      showError(tr('ve_err_vproj', 'Invalid or oversized .vproj project file.'));
      return;
    }
    try {
      var rawText = await file.text();
      var parsed = JSON.parse(rawText);
      activeRecentId = nextId('recent');
      var ok = await applyParsedProject(parsed, 've_proj_loaded', 'Project (.vproj) loaded cleanly!');
      if (ok) saveCurrentProjectToRecent();
    } catch (err) {
      console.error(err);
      showError(tr('ve_err_vproj', 'Invalid or corrupted .vproj project file.'));
    }
  }

  async function handleUnifiedStartFiles(fileList) {
    if (!fileList || !fileList.length) return;
    var files = Array.prototype.slice.call(fileList);
    var vprojFiles = [];
    var mediaFiles = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var ext = (f.name.split('.').pop() || '').toLowerCase();
      if (ext === 'vproj' || ext === 'json' || f.type === 'application/json') {
        vprojFiles.push(f);
      } else {
        mediaFiles.push(f);
      }
    }
    if (vprojFiles.length) {
      await openProjectFile(vprojFiles[0]);
    }
    if (mediaFiles.length) {
      await loadMediaFiles(mediaFiles);
    }
  }

  /* ============================================================================
     EVENT BINDINGS (CANVAS INTERACTION, PREVIEW ZOOM/PAN, TIMELINE POINTERS)
     ============================================================================ */
  function canvasEventToCoords(ev) {
    var rect = el.stageCanvas.getBoundingClientRect();
    var x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * el.stageCanvas.width;
    var y = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * el.stageCanvas.height;
    return { x: x, y: y };
  }

  function hitTestStageBox(pt, box, pad) {
    if (!box) return false;
    var p = pad || 0;
    var dx = pt.x - box.cx;
    var dy = pt.y - box.cy;
    var cos = Math.cos(-(box.rot || 0));
    var sin = Math.sin(-(box.rot || 0));
    var rx = dx * cos - dy * sin;
    var ry = dx * sin + dy * cos;
    return Math.abs(rx) <= box.w / 2 + p && Math.abs(ry) <= box.h / 2 + p;
  }

  function bindStageCanvasInteractions() {
    if (!el.stageCanvas) return;

    if (el.stageViewport) {
      el.stageViewport.addEventListener('wheel', function (ev) {
        ev.preventDefault();
        var cur = previewZoomMode === 'fit' ? 1 : previewZoomScale;
        var next = ev.deltaY < 0 ? cur + 0.1 : cur - 0.1;
        setPreviewZoom(next);
      }, { passive: false });

      el.stageViewport.addEventListener('pointerdown', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('#veFloatingCtx')) return;
        if (previewPanMode || ev.button === 1 || ev.altKey) {
          if (previewZoomMode === 'fit' && !ev.altKey && ev.button !== 1) return;
          ev.preventDefault();
          previewPanDrag = { startX: ev.clientX, startY: ev.clientY, origPanX: previewPanX, origPanY: previewPanY };
          el.stageViewport.classList.add('is-grabbing');
          try { el.stageViewport.setPointerCapture(ev.pointerId); } catch (_e) {}
          return;
        }
        if (ev.target === el.stageViewport && gizmoVisible) {
          hideSelectionGizmo(false);
          syncAllUI();
          renderStage(playhead, true);
          renderTimeline();
        }
      });

      el.stageViewport.addEventListener('pointermove', function (ev) {
        if (!previewPanDrag) return;
        previewPanX = previewPanDrag.origPanX + (ev.clientX - previewPanDrag.startX);
        previewPanY = previewPanDrag.origPanY + (ev.clientY - previewPanDrag.startY);
        clampPreviewPan();
        applyPreviewTransform();
      });

      var endViewportPan = function () {
        if (!previewPanDrag) return;
        previewPanDrag = null;
        el.stageViewport.classList.remove('is-grabbing');
      };
      el.stageViewport.addEventListener('pointerup', endViewportPan);
      el.stageViewport.addEventListener('pointercancel', endViewportPan);
      el.stageViewport.addEventListener('dragover', function (ev) {
        if (ev.dataTransfer && ev.dataTransfer.types && Array.prototype.indexOf.call(ev.dataTransfer.types, 'Files') !== -1) {
          ev.preventDefault();
        }
      });
      el.stageViewport.addEventListener('drop', function (ev) {
        if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) {
          ev.preventDefault();
          handleUnifiedStartFiles(ev.dataTransfer.files);
        }
      });
    }

    function snapAngleDeg(deg) {
      var targets = [0, 45, 90, 135, 180, -45, -90, -135, -180];
      for (var i = 0; i < targets.length; i++) {
        if (Math.abs(deg - targets[i]) <= 4.5) return targets[i];
      }
      return Math.round(deg);
    }

    function getPointerPairMetrics() {
      var vals = Array.from(activeStagePointers.values());
      if (vals.length < 2) return null;
      var dx = vals[1].x - vals[0].x;
      var dy = vals[1].y - vals[0].y;
      return {
        dist: Math.max(12, Math.hypot(dx, dy)),
        angle: Math.atan2(dy, dx) * (180 / Math.PI)
      };
    }

    el.stageCanvas.addEventListener('pointerdown', function (ev) {
      if (previewPanMode || ev.button === 1 || ev.altKey) return;
      var pt = canvasEventToCoords(ev);
      activeStagePointers.set(ev.pointerId, pt);
      var w = el.stageCanvas.width;
      var h = el.stageCanvas.height;

      // Multi-touch 2-finger pinch-to-scale & rotate
      if (activeStagePointers.size === 2) {
        var pair = getPointerPairMetrics();
        var targetObj = selection.track === 2
          ? project.overlays.find(function (o) { return o.id === selection.id; })
          : (!project.videoLocked ? getActiveClip() : null);
        if (pair && targetObj) {
          stageDrag = null;
          pushUndo();
          pinchState = {
            track: selection.track === 2 ? 2 : 1,
            itemId: targetObj.id,
            startDist: pair.dist,
            startAngle: pair.angle,
            origSx: targetObj.scaleX !== undefined ? targetObj.scaleX : (targetObj.scale || 1),
            origSy: targetObj.scaleY !== undefined ? targetObj.scaleY : (targetObj.scale || 1),
            origRot: targetObj.rotation || 0
          };
          try { el.stageCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
          return;
        }
      }

      // 1. Check selected 8-handle + rotate gizmo handles ONLY when gizmoVisible is true
      var activeBox = gizmoVisible
        ? (selection.track === 2 ? currentOverlayBox : (!project.videoLocked && selection.track === 1 ? currentClipBox : null))
        : null;
      if (activeBox) {
        var b = activeBox;
        var dx = pt.x - b.cx;
        var dy = pt.y - b.cy;
        var cos = Math.cos(-b.rot);
        var sin = Math.sin(-b.rot);
        var lx = dx * cos - dy * sin;
        var ly = dx * sin + dy * cos;
        var hw = b.gizmoHw || (b.w / 2 + 8);
        var hh = b.gizmoHh || (b.h / 2 + 8);
        var rotDist = b.gizmoRotDist || 28;

        var targetItem = selection.track === 2
          ? project.overlays.find(function (o) { return o.id === b.id; })
          : project.clips.find(function (c) { return c.id === b.id; });
        var curSx = targetItem ? (targetItem.scaleX !== undefined ? targetItem.scaleX : (targetItem.scale || 1)) : 1;
        var curSy = targetItem ? (targetItem.scaleY !== undefined ? targetItem.scaleY : (targetItem.scale || 1)) : 1;

        // Top rotate knob
        if (Math.hypot(lx, ly + hh + rotDist) <= 24) {
          pushUndo();
          stageDrag = { track: selection.track, mode: 'rotate', itemId: b.id, cx: b.cx, cy: b.cy, curRotDeg: targetItem ? (targetItem.rotation || 0) : 0 };
          try { el.stageCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
          return;
        }

        // 4 Corner proportional resize handles (nw, ne, se, sw)
        var cornerHits = [
          [-hw, -hh],
          [hw, -hh],
          [hw, hh],
          [-hw, hh]
        ];
        for (var ch = 0; ch < cornerHits.length; ch++) {
          if (Math.hypot(lx - cornerHits[ch][0], ly - cornerHits[ch][1]) <= 22) {
            pushUndo();
            stageDrag = {
              track: selection.track,
              mode: 'scale-corner',
              itemId: b.id,
              cx: b.cx,
              cy: b.cy,
              startDist: Math.max(12, Math.hypot(dx, dy)),
              origSx: curSx,
              origSy: curSy
            };
            try { el.stageCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
            return;
          }
        }

        // 4 Edge midpoint resize handles (n, s -> scale-y; w, e -> scale-x)
        if (Math.hypot(lx, ly + hh) <= 22 || Math.hypot(lx, ly - hh) <= 22) {
          pushUndo();
          stageDrag = {
            track: selection.track,
            mode: 'scale-y',
            itemId: b.id,
            cx: b.cx,
            cy: b.cy,
            rot: b.rot,
            startHalf: Math.max(12, Math.abs(ly)),
            origSy: curSy
          };
          try { el.stageCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
          return;
        }
        if (Math.hypot(lx + hw, ly) <= 22 || Math.hypot(lx - hw, ly) <= 22) {
          pushUndo();
          stageDrag = {
            track: selection.track,
            mode: 'scale-x',
            itemId: b.id,
            cx: b.cx,
            cy: b.cy,
            rot: b.rot,
            startHalf: Math.max(12, Math.abs(lx)),
            origSx: curSx
          };
          try { el.stageCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
          return;
        }
      }

      // 2. Smart Layer Priority: if selected Track 2 overlay is active and clicked within +32px, keep dragging it
      if (gizmoVisible && selection.track === 2 && selection.id && currentOverlayBox && hitTestStageBox(pt, currentOverlayBox, 32)) {
        var selOv = project.overlays.find(function (o) { return o.id === selection.id; });
        if (selOv && playhead >= selOv.startTime && playhead <= selOv.endTime) {
          pushUndo();
          stageDrag = {
            track: 2,
            mode: 'move',
            itemId: selOv.id,
            startPtX: pt.x,
            startPtY: pt.y,
            origX: selOv.x,
            origY: selOv.y,
            snapGuideX: false,
            snapGuideY: false
          };
          try { el.stageCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
          syncAllUI();
          renderStage(playhead, true);
          return;
        }
      }

      // 2b. Hit test active Track 2 overlays top-down with generous +24px hitbox
      var tempCtx = el.stageCanvas.getContext('2d');
      for (var i = project.overlays.length - 1; i >= 0; i--) {
        var ov = project.overlays[i];
        if (playhead < ov.startTime || playhead > ov.endTime) continue;
        var cachedEntry = lastDrawnOverlayBoxes.find(function (e) { return e.id === ov.id; });
        var box = cachedEntry ? cachedEntry.box : drawOverlayItem(tempCtx, ov, playhead, w, h);
        if (hitTestStageBox(pt, box, 24)) {
          selection = { track: 2, id: ov.id };
          gizmoVisible = true;
          if (drawerOpen) {
            setActiveTab(ov.kind === 'text' ? 'text' : (ov.kind === 'image' ? 'image' : 'stickers'), true);
          }
          pushUndo();
          stageDrag = {
            track: 2,
            mode: 'move',
            itemId: ov.id,
            startPtX: pt.x,
            startPtY: pt.y,
            origX: ov.x,
            origY: ov.y,
            snapGuideX: false,
            snapGuideY: false
          };
          try { el.stageCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
          invalidateTimelineCache();
          syncAllUI();
          renderStage(playhead, true);
          renderTimeline();
          return;
        }
      }

      // 3. Hit test Track 1 clip at playhead using drawn bounding box (skipped when videoLocked)
      if (!project.videoLocked) {
        var layout = getClipLayout();
        var active = layout.find(function (l) { return playhead >= l.start && playhead <= l.end; });
        if (active && (!lastDrawnClipBox || hitTestStageBox(pt, lastDrawnClipBox, 10))) {
          var clipObj = active.clip;
          normalizeClipProps(clipObj, active.start);
          selection = { track: 1, id: clipObj.id };
          gizmoVisible = true;
          if (drawerOpen) setActiveTab('clip', true);
          pushUndo();
          stageDrag = {
            track: 1,
            mode: 'move',
            itemId: clipObj.id,
            startPtX: pt.x,
            startPtY: pt.y,
            origX: clipObj.posX,
            origY: clipObj.posY,
            snapGuideX: false,
            snapGuideY: false
          };
          try { el.stageCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
          invalidateTimelineCache();
          syncAllUI();
          renderStage(playhead, true);
          renderTimeline();
          return;
        }
      }

      // 4. Clicked empty canvas background / locked video / Track 1 gap -> cleanly dismiss active gizmo
      if (gizmoVisible) {
        hideSelectionGizmo(false);
        syncAllUI();
        renderStage(playhead, true);
        renderTimeline();
      }
    });

    el.stageCanvas.addEventListener('pointermove', function (ev) {
      if (previewPanDrag) {
        previewPanX = previewPanDrag.origPanX + (ev.clientX - previewPanDrag.startX);
        previewPanY = previewPanDrag.origPanY + (ev.clientY - previewPanDrag.startY);
        clampPreviewPan();
        applyPreviewTransform();
        return;
      }

      var pt = canvasEventToCoords(ev);
      if (activeStagePointers.has(ev.pointerId)) {
        activeStagePointers.set(ev.pointerId, pt);
      }

      // 2-finger pinch scale & rotate
      if (pinchState && activeStagePointers.size >= 2) {
        if (pinchState.track === 1 && project.videoLocked) return;
        var pair = getPointerPairMetrics();
        if (pair) {
          var ratio = pair.dist / pinchState.startDist;
          var angDiff = pair.angle - pinchState.startAngle;
          var tgt = pinchState.track === 2
            ? project.overlays.find(function (o) { return o.id === pinchState.itemId; })
            : project.clips.find(function (c) { return c.id === pinchState.itemId; });
          if (tgt) {
            var nsx = Math.max(0.2, Math.min(4.0, pinchState.origSx * ratio));
            var nsy = Math.max(0.2, Math.min(4.0, pinchState.origSy * ratio));
            tgt.scaleX = nsx;
            tgt.scaleY = nsy;
            tgt.scale = (nsx + nsy) * 0.5;
            tgt.rotation = snapAngleDeg(pinchState.origRot + angDiff);
            renderStage(playhead, true);
          }
        }
        return;
      }

      if (!stageDrag) {
        // Hover cursor hint over gizmo handles, Track 2 overlays, or explicit Pan mode
        if (previewPanMode) {
          el.stageCanvas.style.cursor = 'grab';
          return;
        }
        var hBox = gizmoVisible
          ? (selection.track === 2 ? currentOverlayBox : (!project.videoLocked && selection.track === 1 ? currentClipBox : null))
          : null;
        if (hBox) {
          var hdx = pt.x - hBox.cx;
          var hdy = pt.y - hBox.cy;
          var hcos = Math.cos(-hBox.rot);
          var hsin = Math.sin(-hBox.rot);
          var hlx = hdx * hcos - hdy * hsin;
          var hly = hdx * hsin + hdy * hcos;
          var hhw = hBox.gizmoHw || (hBox.w / 2 + 8);
          var hhh = hBox.gizmoHh || (hBox.h / 2 + 8);
          var hrot = hBox.gizmoRotDist || 28;
          if (Math.hypot(hlx, hly + hhh + hrot) <= 20) { el.stageCanvas.style.cursor = 'grab'; return; }
          if (Math.hypot(hlx - hhw, hly - hhh) <= 18 || Math.hypot(hlx + hhw, hly + hhh) <= 18) { el.stageCanvas.style.cursor = 'nwse-resize'; return; }
          if (Math.hypot(hlx + hhw, hly - hhh) <= 18 || Math.hypot(hlx - hhw, hly + hhh) <= 18) { el.stageCanvas.style.cursor = 'nesw-resize'; return; }
          if (Math.hypot(hlx, hly + hhh) <= 18 || Math.hypot(hlx, hly - hhh) <= 18) { el.stageCanvas.style.cursor = 'ns-resize'; return; }
          if (Math.hypot(hlx + hhw, hly) <= 18 || Math.hypot(hlx - hhw, hly) <= 18) { el.stageCanvas.style.cursor = 'ew-resize'; return; }
        }
        if (gizmoVisible && selection.track === 2 && currentOverlayBox && hitTestStageBox(pt, currentOverlayBox, 32)) {
          el.stageCanvas.style.cursor = 'move';
          return;
        }
        for (var hi = lastDrawnOverlayBoxes.length - 1; hi >= 0; hi--) {
          if (hitTestStageBox(pt, lastDrawnOverlayBoxes[hi].box, 24)) {
            el.stageCanvas.style.cursor = 'move';
            return;
          }
        }
        if (hBox && hitTestStageBox(pt, hBox, 10)) {
          el.stageCanvas.style.cursor = 'move';
          return;
        }
        el.stageCanvas.style.cursor = 'default';
        return;
      }

      if (stageDrag.track === 1 && project.videoLocked) return;
      var target = stageDrag.track === 2
        ? project.overlays.find(function (o) { return o.id === stageDrag.itemId; })
        : project.clips.find(function (c) { return c.id === stageDrag.itemId; });
      if (!target) return;

      if (stageDrag.mode === 'move') {
        var dxNorm = (pt.x - stageDrag.startPtX) / el.stageCanvas.width;
        var dyNorm = (pt.y - stageDrag.startPtY) / el.stageCanvas.height;
        var rawX = stageDrag.track === 2
          ? Math.max(0.04, Math.min(0.96, stageDrag.origX + dxNorm))
          : Math.max(-0.5, Math.min(1.5, stageDrag.origX + dxNorm));
        var rawY = stageDrag.track === 2
          ? Math.max(0.04, Math.min(0.96, stageDrag.origY + dyNorm))
          : Math.max(-0.5, Math.min(1.5, stageDrag.origY + dyNorm));

        stageDrag.snapGuideX = Math.abs(rawX - 0.5) <= 0.02;
        stageDrag.snapGuideY = Math.abs(rawY - 0.5) <= 0.02;
        var snappedX = stageDrag.snapGuideX ? 0.5 : rawX;
        var snappedY = stageDrag.snapGuideY ? 0.5 : rawY;

        if (stageDrag.track === 2) {
          target.x = snappedX;
          target.y = snappedY;
        } else {
          target.posX = snappedX;
          target.posY = snappedY;
        }
      } else if (stageDrag.mode === 'scale-corner') {
        var d = Math.max(10, Math.hypot(pt.x - stageDrag.cx, pt.y - stageDrag.cy));
        var factor = d / stageDrag.startDist;
        var nsx = Math.max(0.2, Math.min(4.0, stageDrag.origSx * factor));
        var nsy = Math.max(0.2, Math.min(4.0, stageDrag.origSy * factor));
        target.scaleX = nsx;
        target.scaleY = nsy;
        target.scale = (nsx + nsy) * 0.5;
      } else if (stageDrag.mode === 'scale-x') {
        var ldx = pt.x - stageDrag.cx;
        var ldy = pt.y - stageDrag.cy;
        var localX = Math.abs(ldx * Math.cos(-stageDrag.rot) - ldy * Math.sin(-stageDrag.rot));
        var nextSx = Math.max(0.2, Math.min(4.0, stageDrag.origSx * (localX / stageDrag.startHalf)));
        target.scaleX = nextSx;
        if (target.scaleY === undefined) target.scaleY = target.scale || 1;
        target.scale = (nextSx + target.scaleY) * 0.5;
      } else if (stageDrag.mode === 'scale-y') {
        var ydx = pt.x - stageDrag.cx;
        var ydy = pt.y - stageDrag.cy;
        var localY = Math.abs(ydx * Math.sin(-stageDrag.rot) + ydy * Math.cos(-stageDrag.rot));
        var nextSy = Math.max(0.2, Math.min(4.0, stageDrag.origSy * (localY / stageDrag.startHalf)));
        target.scaleY = nextSy;
        if (target.scaleX === undefined) target.scaleX = target.scale || 1;
        target.scale = (target.scaleX + nextSy) * 0.5;
      } else if (stageDrag.mode === 'rotate') {
        var ang = Math.atan2(pt.y - stageDrag.cy, pt.x - stageDrag.cx) * (180 / Math.PI) + 90;
        var normAng = ((ang + 180) % 360 + 360) % 360 - 180;
        var snappedDeg = snapAngleDeg(normAng);
        target.rotation = snappedDeg;
        stageDrag.curRotDeg = snappedDeg;
      }
      renderStage(playhead, true);
    });

    var endDrag = function (ev) {
      if (previewPanDrag) {
        previewPanDrag = null;
        if (el.stageViewport) el.stageViewport.classList.remove('is-grabbing');
      }
      var hadDrag = !!(stageDrag || pinchState);
      if (ev && ev.pointerId !== undefined) activeStagePointers.delete(ev.pointerId);
      if (activeStagePointers.size < 2) pinchState = null;
      stageDrag = null;
      if (hadDrag) syncAllUI();
      renderStage(playhead, true);
    };
    el.stageCanvas.addEventListener('pointerup', endDrag);
    el.stageCanvas.addEventListener('pointercancel', endDrag);
  }

  function hitTestTimelineAt(x, y, width, stageHeight, vp) {
    var t = tlXToTime(x, width, vp);
    var lanes = getTimelineLanes(stageHeight);
    if (y >= lanes.fx.top && y <= lanes.fx.bot) {
      var hitVc = null;
      for (var vi = project.vfxClips.length - 1; vi >= 0; vi--) {
        var vc = project.vfxClips[vi];
        if (t >= vc.startTime && t <= vc.endTime) { hitVc = vc; break; }
      }
      return { track: 4, time: t, item: hitVc, bounds: hitVc ? { start: hitVc.startTime, end: hitVc.endTime } : null };
    }
    if (y >= lanes.t2.top && y <= lanes.t2.bot) {
      var ovLayout = computeOverlaySubLanes(lanes.t2);
      var hitOv = null;
      for (var i = project.overlays.length - 1; i >= 0; i--) {
        var o = project.overlays[i];
        if (t < o.startTime || t > o.endTime) continue;
        var sb = ovLayout.byId.get(o.id);
        if (sb && y >= sb.top - 1 && y <= sb.top + sb.height + 1) {
          hitOv = o;
          break;
        }
      }
      return { track: 2, time: t, item: hitOv, bounds: hitOv ? { start: hitOv.startTime, end: hitOv.endTime } : null };
    }
    if (y >= lanes.t1.top && y <= lanes.t1.bot) {
      var layout = getClipLayout();
      var hitClip = layout.find(function (l) { return t >= l.start && t <= l.end; });
      return { track: 1, time: t, item: hitClip ? hitClip.clip : null, bounds: hitClip ? { start: hitClip.start, end: hitClip.end } : null };
    }
    if (y >= lanes.t3.top) {
      var hitAud = project.musicClips.find(function (m) {
        var mEnd = m.offset + musicClipDur(m);
        return t >= m.offset && t <= mEnd;
      }) || null;
      return {
        track: 3,
        time: t,
        item: hitAud,
        bounds: hitAud ? { start: hitAud.offset, end: hitAud.offset + musicClipDur(hitAud) } : null
      };
    }
    return { track: 0, time: t, item: null, bounds: null };
  }

  function bindTimelineInteractions() {
    if (!el.tlStage) return;

    el.tlStage.addEventListener('pointerdown', function (ev) {
      if (ev.target.closest('.ve-handle')) return;
      var rect = el.tlStage.getBoundingClientRect();
      var x = ev.clientX - rect.left;
      var y = ev.clientY - rect.top;
      var vp = getTimelineViewport();
      var hit = hitTestTimelineAt(x, y, rect.width, rect.height, vp);

      // Interactive Scissors / Razor Cut mode: cut clicked bar immediately!
      if (scissorsMode && hit.track > 0) {
        var cutOk = false;
        if (hit.track === 1) cutOk = cutTrack1ClipAt(hit.time);
        else if (hit.track === 2) cutOk = cutTrack2OverlayAt(hit.time, hit.item ? hit.item.id : null);
        else if (hit.track === 3) cutOk = cutTrack3AudioAt(hit.time, hit.item ? hit.item.id : null);
        else if (hit.track === 4) cutOk = cutTrack4VfxAt(hit.time, hit.item ? hit.item.id : null);
        if (!cutOk) {
          showToast(tr('ve_err_split_pos', 'Move the playhead or click inside a clip (away from edges) to cut.'), 'err');
        }
        return;
      }

      if (hit.track > 0 && hit.item && hit.bounds) {
        selection = { track: hit.track, id: hit.item.id };
        if (hit.track === 3 || hit.track === 4) {
          gizmoVisible = false;
        }
        if (drawerOpen) {
          if (hit.track === 1) setActiveTab('clip', true);
          else if (hit.track === 2) setActiveTab(hit.item.kind === 'text' ? 'text' : (hit.item.kind === 'image' ? 'image' : 'stickers'), true);
          else if (hit.track === 3) setActiveTab('audio', true);
          else if (hit.track === 4) setActiveTab('filters', true);
        }

        var itemStart = hit.bounds.start;
        var itemDur = Math.max(MIN_CLIP_DUR, hit.bounds.end - hit.bounds.start);
        tlClipDrag = {
          track: hit.track,
          id: hit.item.id,
          startClientX: ev.clientX,
          clickTime: hit.time,
          rect: rect,
          vp: vp,
          origStart: itemStart,
          curStart: itemStart,
          dur: itemDur,
          active: false,
          snapTime: null
        };
        el.tlStage.setPointerCapture(ev.pointerId);
        invalidateTimelineCache();
        syncAllUI();
        renderStage(playhead, true);
        renderTimeline();
        return;
      }

      tlPlayheadDrag = true;
      el.tlStage.setPointerCapture(ev.pointerId);
      seekPlayhead(hit.time);
      syncAllUI();
    });

    el.tlStage.addEventListener('pointermove', function (ev) {
      var rect = el.tlStage.getBoundingClientRect();
      var x = ev.clientX - rect.left;
      var y = ev.clientY - rect.top;
      var vp = getTimelineViewport();

      if (tlClipDrag) {
        rulerHoverTime = null;
        var dx = ev.clientX - tlClipDrag.startClientX;
        if (!tlClipDrag.active && Math.abs(dx) >= 4) {
          tlClipDrag.active = true;
          pushUndo();
          el.tlStage.classList.add('is-dragging-clip');
        }
        if (!tlClipDrag.active) return;

        var dt = (dx / Math.max(1, tlClipDrag.rect.width)) * tlClipDrag.vp.viewDur;
        var maxStart = Math.max(0, MAX_TIMELINE_SEC - tlClipDrag.dur);
        var rawStart = Math.max(0, Math.min(maxStart, tlClipDrag.origStart + dt));
        var candidates = getSnapCandidates(tlClipDrag.track, tlClipDrag.id);
        var snapL = findNearestSnap(rawStart, candidates);
        var snapR = findNearestSnap(rawStart + tlClipDrag.dur, candidates);
        var chosenSnap = null;
        var finalStart = rawStart;

        if (snapL !== null && snapR !== null) {
          if (Math.abs(snapL - rawStart) <= Math.abs(snapR - (rawStart + tlClipDrag.dur))) {
            chosenSnap = snapL;
            finalStart = snapL;
          } else {
            chosenSnap = snapR;
            finalStart = snapR - tlClipDrag.dur;
          }
        } else if (snapL !== null) {
          chosenSnap = snapL;
          finalStart = snapL;
        } else if (snapR !== null) {
          chosenSnap = snapR;
          finalStart = snapR - tlClipDrag.dur;
        }

        finalStart = Math.max(0, Math.min(maxStart, finalStart));
        tlClipDrag.curStart = finalStart;
        tlClipDrag.snapTime = chosenSnap;

        if (tlClipDrag.track === 1) {
          var c = project.clips.find(function (it) { return it.id === tlClipDrag.id; });
          if (c) {
            var prevStart = c.startTime || 0;
            c.startTime = finalStart;
            shiftLinkedAudioForClip(c, finalStart - prevStart);
          }
        } else if (tlClipDrag.track === 2) {
          var ov = project.overlays.find(function (o) { return o.id === tlClipDrag.id; });
          if (ov) {
            ov.startTime = finalStart;
            ov.endTime = finalStart + tlClipDrag.dur;
          }
        } else if (tlClipDrag.track === 4) {
          var vc = project.vfxClips.find(function (v) { return v.id === tlClipDrag.id; });
          if (vc) {
            vc.startTime = finalStart;
            vc.endTime = finalStart + tlClipDrag.dur;
          }
        } else if (tlClipDrag.track === 3) {
          var m = project.musicClips.find(function (aud) { return aud.id === tlClipDrag.id; });
          if (m) m.offset = finalStart;
        }

        invalidateTimelineCache();
        renderStage(playhead, true);
        renderTimeline();
        syncAllUI();
        return;
      }

      if (tlPlayheadDrag) {
        rulerHoverTime = null;
        seekPlayhead(tlXToTime(x, rect.width, vp));
        return;
      }
      if (scissorsMode) {
        rulerHoverTime = null;
        el.tlStage.style.cursor = '';
        var hit = hitTestTimelineAt(x, y, rect.width, rect.height, vp);
        var canCut = !!(hit.item && hit.bounds && hit.time > hit.bounds.start + 0.14 && hit.time < hit.bounds.end - 0.14);
        scissorsHover = { x: x, y: y, time: hit.time, track: hit.track, hit: canCut };
        renderTimeline();
        return;
      }

      var hoverLanes = getTimelineLanes(rect.height);
      if (y >= 0 && y < hoverLanes.rulerH) {
        var nextHoverT = tlXToTime(x, rect.width, vp);
        if (rulerHoverTime === null || Math.abs(rulerHoverTime - nextHoverT) > 0.004) {
          rulerHoverTime = nextHoverT;
          renderTimeline();
        }
      } else if (rulerHoverTime !== null) {
        rulerHoverTime = null;
        renderTimeline();
      }

      var hoverHit = hitTestTimelineAt(x, y, rect.width, rect.height, vp);
      el.tlStage.style.cursor = hoverHit.item ? 'grab' : 'crosshair';
    });

    el.tlStage.addEventListener('pointerleave', function () {
      if (!tlClipDrag && !tlPlayheadDrag) {
        el.tlStage.style.cursor = '';
      }
      var needRedraw = false;
      if (scissorsHover) {
        scissorsHover = null;
        needRedraw = true;
      }
      if (rulerHoverTime !== null) {
        rulerHoverTime = null;
        needRedraw = true;
      }
      if (needRedraw) {
        renderTimeline();
      }
    });

    el.tlStage.addEventListener('wheel', function (ev) {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      var rect = el.tlStage.getBoundingClientRect();
      var vp = getTimelineViewport();
      var tCursor = tlXToTime(ev.clientX - rect.left, rect.width, vp);
      var factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
      setTimelineZoom(tlZoom * factor, tCursor);
    }, { passive: false });

    var endTl = function () {
      if (tlClipDrag) {
        var wasActive = tlClipDrag.active;
        var clickT = tlClipDrag.clickTime;
        tlClipDrag = null;
        el.tlStage.classList.remove('is-dragging-clip');
        if (!wasActive) {
          seekPlayhead(clickT);
        } else {
          if (isPlaying) scheduleWebAudioPlayback(playhead);
          renderStage(playhead, true);
          renderTimeline();
          syncAllUI();
        }
      }
      el.tlStage.style.cursor = '';
      tlPlayheadDrag = false;
    };
    el.tlStage.addEventListener('pointerup', endTl);
    el.tlStage.addEventListener('pointercancel', endTl);

    function startHandleDrag(side, ev) {
      ev.stopPropagation();
      pushUndo();
      var rect = el.tlStage.getBoundingClientRect();
      tlHandleDrag = { side: side, rect: rect, vp: getTimelineViewport() };
      ev.currentTarget.setPointerCapture(ev.pointerId);
    }

    function moveHandleDrag(ev) {
      if (!tlHandleDrag) return;
      var rect = tlHandleDrag.rect;
      var t = tlXToTime(ev.clientX - rect.left, rect.width, tlHandleDrag.vp);
      var side = tlHandleDrag.side;

      if (selection.track === 4 && selection.id) {
        var vc = project.vfxClips.find(function (v) { return v.id === selection.id; });
        if (!vc) return;
        if (side === 'start') {
          vc.startTime = Math.max(0, Math.min(vc.endTime - MIN_OVERLAY_DUR, t));
        } else {
          vc.endTime = Math.min(MAX_TIMELINE_SEC, Math.max(vc.startTime + MIN_OVERLAY_DUR, t));
        }
      } else if (selection.track === 1 && selection.id) {
        var layout = getClipLayout();
        var item = layout.find(function (l) { return l.clip.id === selection.id; });
        if (!item) return;
        var c = item.clip;
        var src = mediaSources.get(c.sourceId);
        var maxSrcDur = src ? (src.kind === 'image' ? 20 : src.duration) : 20;
        var spd = c.speed || 1;
        if (side === 'start') {
          var minStart = Math.max(0, item.start - c.srcStart / spd);
          var maxStart = item.end - MIN_CLIP_DUR;
          var newStart = Math.max(minStart, Math.min(maxStart, t));
          c.srcStart = Math.max(0, c.srcStart + (newStart - item.start) * spd);
          c.startTime = newStart;
        } else {
          var newDur = Math.max(MIN_CLIP_DUR, t - item.start);
          var newEnd = Math.min(maxSrcDur, c.srcStart + newDur * spd);
          var maxEndSrc = c.srcStart + (MAX_TIMELINE_SEC - item.start) * spd;
          c.srcEnd = Math.max(c.srcStart + MIN_CLIP_DUR * spd, Math.min(maxEndSrc, newEnd));
        }
      } else if (selection.track === 2 && selection.id) {
        var ov = project.overlays.find(function (o) { return o.id === selection.id; });
        if (!ov) return;
        if (side === 'start') {
          ov.startTime = Math.max(0, Math.min(ov.endTime - MIN_OVERLAY_DUR, t));
        } else {
          ov.endTime = Math.min(MAX_TIMELINE_SEC, Math.max(ov.startTime + MIN_OVERLAY_DUR, t));
        }
      } else if (selection.track === 3 && selection.id) {
        var m = project.musicClips.find(function (aud) { return aud.id === selection.id; });
        if (!m) return;
        var r = musicClipRate(m);
        var maxBufDur = m.buffer ? m.buffer.duration : MAX_TIMELINE_SEC;
        if (side === 'start') {
          var curEnd = m.offset + musicClipDur(m);
          var minOffset = Math.max(0, m.offset - m.srcStart / r);
          var maxOffset = Math.max(minOffset, curEnd - MIN_CLIP_DUR);
          var newOffset = Math.max(minOffset, Math.min(maxOffset, t));
          m.srcStart = Math.max(0, m.srcStart + (newOffset - m.offset) * r);
          m.offset = newOffset;
        } else {
          var reqEnd = m.srcStart + Math.max(MIN_CLIP_DUR * r, (t - m.offset) * r);
          m.srcEnd = Math.min(maxBufDur, reqEnd);
        }
      }

      playhead = Math.min(playhead, getTotalDuration());
      invalidateTimelineCache();
      renderStage(playhead, true);
      renderTimeline();
      syncAllUI();
    }

    function stopHandleDrag() { tlHandleDrag = null; }

    if (el.handleStart) {
      el.handleStart.addEventListener('pointerdown', function (e) { startHandleDrag('start', e); });
      el.handleStart.addEventListener('pointermove', moveHandleDrag);
      el.handleStart.addEventListener('pointerup', stopHandleDrag);
      el.handleStart.addEventListener('pointercancel', stopHandleDrag);
    }
    if (el.handleEnd) {
      el.handleEnd.addEventListener('pointerdown', function (e) { startHandleDrag('end', e); });
      el.handleEnd.addEventListener('pointermove', moveHandleDrag);
      el.handleEnd.addEventListener('pointerup', stopHandleDrag);
      el.handleEnd.addEventListener('pointercancel', stopHandleDrag);
    }
  }

  function bindAllEvents() {
    // Start Project Modal: Aspect Pills (1-Click Instant Start), Close, Optional Media Picker, Unified Dropzone/Browse
    el.startAspectPills.forEach(function (pill) {
      pill.addEventListener('click', function () {
        var asp = pill.dataset.veStartAspect;
        if (!ASPECT_SPECS[asp]) return;
        startAspect = asp;
        el.startAspectPills.forEach(function (p) { p.classList.toggle('is-active', p === pill); });
        startBlankProject();
      });
    });
    if (el.btnStartClose) el.btnStartClose.addEventListener('click', closeStartModal);
    if (el.startScreen) {
      el.startScreen.addEventListener('click', function (e) {
        if (e.target === el.startScreen) closeStartModal();
      });
    }
    if (el.btnStartPickMedia) {
      el.btnStartPickMedia.addEventListener('click', function () {
        if (el.startPickInput) el.startPickInput.click();
      });
    }
    if (el.startPickInput) {
      el.startPickInput.addEventListener('change', function () {
        pendingStartFiles = el.startPickInput.files ? Array.prototype.slice.call(el.startPickInput.files) : [];
        syncStartPickedLabel();
        el.startPickInput.value = '';
      });
    }
    if (el.btnStartBlank) el.btnStartBlank.addEventListener('click', startBlankProject);
    if (el.btnOpenProjStart) el.btnOpenProjStart.addEventListener('click', function () { if (el.projInput) el.projInput.click(); });

    // Unified Browse / Dropzone (accepts .vproj + videos/images/SVGs)
    if (el.btnBrowse) el.btnBrowse.addEventListener('click', function (e) { e.stopPropagation(); if (el.startBrowseInput) el.startBrowseInput.click(); });
    if (el.btnDemo) el.btnDemo.addEventListener('click', function (e) { e.stopPropagation(); loadDemoReelsProject(); });
    if (el.dropzone) {
      el.dropzone.addEventListener('click', function () { if (el.startBrowseInput) el.startBrowseInput.click(); });
      el.dropzone.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (el.startBrowseInput) el.startBrowseInput.click(); }
      });
      ['dragenter', 'dragover'].forEach(function (evName) {
        el.dropzone.addEventListener(evName, function (e) { e.preventDefault(); el.dropzone.classList.add('is-dragover'); });
      });
      ['dragleave', 'drop'].forEach(function (evName) {
        el.dropzone.addEventListener(evName, function (e) { e.preventDefault(); el.dropzone.classList.remove('is-dragover'); });
      });
      el.dropzone.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files) handleUnifiedStartFiles(e.dataTransfer.files);
      });
    }

    if (el.startBrowseInput) el.startBrowseInput.addEventListener('change', function () {
      if (el.startBrowseInput.files) handleUnifiedStartFiles(el.startBrowseInput.files);
      el.startBrowseInput.value = '';
    });
    if (el.mediaInput) el.mediaInput.addEventListener('change', function () {
      if (el.mediaInput.files) loadMediaFiles(el.mediaInput.files);
      el.mediaInput.value = '';
    });
    if (el.logoInput) el.logoInput.addEventListener('change', function () {
      if (el.logoInput.files && el.logoInput.files[0]) loadOverlayLogoFile(el.logoInput.files[0]);
      el.logoInput.value = '';
    });
    if (el.stickerInput) el.stickerInput.addEventListener('change', function () {
      if (el.stickerInput.files && el.stickerInput.files[0]) loadOverlayStickerFile(el.stickerInput.files[0]);
      el.stickerInput.value = '';
    });
    if (el.audioInput) el.audioInput.addEventListener('change', function () {
      if (el.audioInput.files && el.audioInput.files[0]) loadAudioTrackFile(el.audioInput.files[0]);
      el.audioInput.value = '';
    });
    if (el.srtInput) el.srtInput.addEventListener('change', function () {
      if (el.srtInput.files && el.srtInput.files[0]) importSrtFile(el.srtInput.files[0]);
      el.srtInput.value = '';
    });
    if (el.projInput) el.projInput.addEventListener('change', function () {
      if (el.projInput.files && el.projInput.files[0]) openProjectFile(el.projInput.files[0]);
      el.projInput.value = '';
    });
    if (el.relinkInput) el.relinkInput.addEventListener('change', function () {
      if (el.relinkInput.files && el.relinkInput.files.length) relinkMediaFiles(el.relinkInput.files);
      el.relinkInput.value = '';
    });

    // Global Ctrl+V Paste
    document.addEventListener('paste', function (e) {
      var ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
      if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length) {
        e.preventDefault();
        handleUnifiedStartFiles(e.clipboardData.files);
      }
    });

    // Top bar, Safe Zones Cycle, Playback Quality & Shortcuts Popover
    el.aspectBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        if (project.aspect === b.dataset.veAspect) return;
        pushUndo();
        project.aspect = b.dataset.veAspect;
        resetPreviewZoomPan();
        syncAllUI();
        renderStage(playhead, true);
      });
    });
    if (el.btnSafeZone) el.btnSafeZone.addEventListener('click', function () {
      var szOrder = ['off', 'tiktok', 'reels', 'shorts'];
      var curSz = normalizeSafeZonesMode(project.safeZones);
      project.safeZones = szOrder[(szOrder.indexOf(curSz) + 1) % szOrder.length];
      syncAllUI();
      renderStage(playhead, true);
    });
    if (el.btnPlaybackQual && el.qualPopover) {
      el.btnPlaybackQual.addEventListener('click', function (e) {
        e.stopPropagation();
        var isHidden = el.qualPopover.classList.toggle('hide');
        el.btnPlaybackQual.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
      });
    }
    el.qualOpts.forEach(function (opt) {
      opt.addEventListener('click', function (e) {
        e.stopPropagation();
        if (el.qualPopover) el.qualPopover.classList.add('hide');
        if (el.btnPlaybackQual) el.btnPlaybackQual.setAttribute('aria-expanded', 'false');
        setPreviewQualityMode(opt.dataset.veQual || '360', false);
      });
    });
    if (el.btnShortcuts && el.shortcutsPopover) {
      el.btnShortcuts.addEventListener('click', function (e) {
        e.stopPropagation();
        var isHidden = el.shortcutsPopover.classList.toggle('hide');
        el.btnShortcuts.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
      });
    }
    if (el.btnCloseShortcuts && el.shortcutsPopover) {
      el.btnCloseShortcuts.addEventListener('click', function () {
        el.shortcutsPopover.classList.add('hide');
        if (el.btnShortcuts) el.btnShortcuts.setAttribute('aria-expanded', 'false');
      });
    }
    document.addEventListener('click', function (e) {
      if (el.shortcutsPopover && !el.shortcutsPopover.classList.contains('hide')) {
        if (!el.shortcutsPopover.contains(e.target) && !(el.btnShortcuts && el.btnShortcuts.contains(e.target))) {
          el.shortcutsPopover.classList.add('hide');
          if (el.btnShortcuts) el.btnShortcuts.setAttribute('aria-expanded', 'false');
        }
      }
      if (el.qualPopover && !el.qualPopover.classList.contains('hide')) {
        if (!el.qualPopover.contains(e.target) && !(el.btnPlaybackQual && el.btnPlaybackQual.contains(e.target))) {
          el.qualPopover.classList.add('hide');
          if (el.btnPlaybackQual) el.btnPlaybackQual.setAttribute('aria-expanded', 'false');
        }
      }
    });
    if (el.btnOpenProj) el.btnOpenProj.addEventListener('click', function () { if (el.projInput) el.projInput.click(); });
    if (el.btnSaveProj) el.btnSaveProj.addEventListener('click', saveProjectFile);
    if (el.btnAddMedia) el.btnAddMedia.addEventListener('click', function () { if (el.mediaInput) el.mediaInput.click(); });
    if (el.btnLoadDemoTop) el.btnLoadDemoTop.addEventListener('click', loadDemoReelsProject);
    if (el.btnResetAll) el.btnResetAll.addEventListener('click', resetProject);
    if (el.btnExportMp4) el.btnExportMp4.addEventListener('click', startExportMp4);
    if (el.btnCancelExport) el.btnCancelExport.addEventListener('click', function () { exportCancelled = true; });

    // Preview Viewport Zoom & Pan controls
    if (el.btnPrevZoomOut) el.btnPrevZoomOut.addEventListener('click', function () {
      var cur = previewZoomMode === 'fit' ? 1 : previewZoomScale;
      setPreviewZoom(cur - 0.15);
    });
    if (el.btnPrevZoomIn) el.btnPrevZoomIn.addEventListener('click', function () {
      var cur = previewZoomMode === 'fit' ? 1 : previewZoomScale;
      setPreviewZoom(cur + 0.15);
    });
    if (el.prevZoomPreset) el.prevZoomPreset.addEventListener('change', function () {
      var v = el.prevZoomPreset.value;
      setPreviewZoom(v === 'fit' ? 'fit' : Number(v));
    });
    if (el.prevZoomSlider) el.prevZoomSlider.addEventListener('input', function () {
      setPreviewZoom(Number(el.prevZoomSlider.value) || 1);
    });
    if (el.btnPrevPan) el.btnPrevPan.addEventListener('click', function () {
      previewPanMode = !previewPanMode;
      if (previewPanMode && previewZoomMode === 'fit') {
        previewZoomMode = 'custom';
        previewZoomScale = 1.25;
      }
      applyPreviewTransform();
    });

    // Transport & mobile quickbar
    if (el.btnFullscreen) el.btnFullscreen.addEventListener('click', toggleStageFullscreen);
    if (el.btnPlayPause) el.btnPlayPause.addEventListener('click', togglePlayback);
    if (el.btnBack1s) el.btnBack1s.addEventListener('click', function () { seekPlayhead(playhead - 1); });
    if (el.btnFwd1s) el.btnFwd1s.addEventListener('click', function () { seekPlayhead(playhead + 1); });
    if (el.btnBack1f) el.btnBack1f.addEventListener('click', function () { seekPlayhead(playhead - 1 / 30); });
    if (el.btnFwd1f) el.btnFwd1f.addEventListener('click', function () { seekPlayhead(playhead + 1 / 30); });

    if (el.btnMobPlay) el.btnMobPlay.addEventListener('click', togglePlayback);
    if (el.btnMobScissors) el.btnMobScissors.addEventListener('click', function () { toggleScissorsMode(); });
    if (el.btnMobSplit) el.btnMobSplit.addEventListener('click', splitAtPlayhead);
    if (el.btnMobDelete) el.btnMobDelete.addEventListener('click', deleteSelectedItem);
    if (el.btnMobAddText) el.btnMobAddText.addEventListener('click', function () { openDrawer('text'); addNewTextOverlay(); });
    if (el.btnMobUndo) el.btnMobUndo.addEventListener('click', doUndo);
    if (el.btnMobExport) el.btnMobExport.addEventListener('click', startExportMp4);

    // Smart Floating Context Bar (Shown ONLY when gizmoVisible)
    if (el.btnCtxCenter) el.btnCtxCenter.addEventListener('click', function () {
      if (selection.track === 2 && selection.id) {
        var ov = project.overlays.find(function (o) { return o.id === selection.id; });
        if (!ov) return;
        pushUndo();
        ov.x = 0.5;
        ov.y = 0.5;
        renderStage(playhead, true);
      } else if (selection.track === 1 && selection.id) {
        var cl = project.clips.find(function (c) { return c.id === selection.id; });
        if (!cl) return;
        pushUndo();
        cl.posX = 0.5;
        cl.posY = 0.5;
        renderStage(playhead, true);
      }
    });
    if (el.btnCtxReset) el.btnCtxReset.addEventListener('click', function () {
      if (selection.track === 2 && selection.id) {
        var ov = project.overlays.find(function (o) { return o.id === selection.id; });
        if (!ov) return;
        pushUndo();
        ov.x = 0.5;
        ov.y = 0.5;
        ov.scale = 1;
        ov.scaleX = 1;
        ov.scaleY = 1;
        ov.rotation = 0;
        renderStage(playhead, true);
      } else if (selection.track === 1 && selection.id) {
        var cl = project.clips.find(function (c) { return c.id === selection.id; });
        if (!cl) return;
        pushUndo();
        cl.posX = 0.5;
        cl.posY = 0.5;
        cl.scale = 1;
        cl.scaleX = 1;
        cl.scaleY = 1;
        cl.rotation = 0;
        cl.flipH = false;
        cl.flipV = false;
        renderStage(playhead, true);
      }
    });
    if (el.btnCtxSplit) el.btnCtxSplit.addEventListener('click', splitAtPlayhead);
    if (el.btnCtxDup) el.btnCtxDup.addEventListener('click', duplicateSelectedItem);
    if (el.btnCtxDel) el.btnCtxDel.addEventListener('click', deleteSelectedItem);

    // Slim Icon Rail + Collapsible Tool Drawer
    if (el.btnCloseDrawer) el.btnCloseDrawer.addEventListener('click', closeDrawer);
    el.tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        toggleRailTab(btn.dataset.veTab);
      });
    });

    // Draggable Vertical Splitter Between Stage & Timeline
    if (el.tlSplitter && el.studioShell) {
      var getCurrentTlHeight = function () {
        if (el.timelineCard) {
          var cardH = el.timelineCard.getBoundingClientRect().height;
          if (cardH >= 80) return cardH;
        }
        var cssVal = parseFloat(el.studioShell.style.getPropertyValue('--ve-tl-h'));
        return Number.isFinite(cssVal) && cssVal >= 80 ? cssVal : 148;
      };
      var applySplitHeights = function (tlH) {
        var clampedTl = Math.max(128, Math.min(340, Math.round(tlH)));
        el.studioShell.style.setProperty('--ve-tl-h', clampedTl + 'px');
        el.tlSplitter.setAttribute('aria-valuenow', String(clampedTl));
        fitStageCanvasToViewport();
        applyPreviewTransform();
        invalidateTimelineCache();
        renderTimeline();
      };
      el.tlSplitter.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        tlSplitterDrag = {
          startY: ev.clientY,
          origTlH: getCurrentTlHeight()
        };
        el.tlSplitter.classList.add('is-dragging');
        try { el.tlSplitter.setPointerCapture(ev.pointerId); } catch (_e) {}
      });
      el.tlSplitter.addEventListener('pointermove', function (ev) {
        if (!tlSplitterDrag) return;
        var dy = ev.clientY - tlSplitterDrag.startY;
        applySplitHeights(tlSplitterDrag.origTlH - dy);
      });
      var endSplitter = function () {
        if (!tlSplitterDrag) return;
        tlSplitterDrag = null;
        el.tlSplitter.classList.remove('is-dragging');
      };
      el.tlSplitter.addEventListener('pointerup', endSplitter);
      el.tlSplitter.addEventListener('pointercancel', endSplitter);
      el.tlSplitter.addEventListener('keydown', function (ev) {
        if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
        ev.preventDefault();
        var delta = ev.key === 'ArrowUp' ? 16 : -16;
        applySplitHeights(getCurrentTlHeight() + delta);
      });
    }

    // Video Lock toggle (Timeline, Clip drawer & Floating Context)
    function toggleVideoLock() {
      pushUndo();
      project.videoLocked = !project.videoLocked;
      if (project.videoLocked && selection.track === 1) {
        gizmoVisible = false;
        currentClipBox = null;
      }
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
      showToast(
        project.videoLocked
          ? tr('ve_video_locked_toast', 'Background video locked — drag overlays freely!')
          : tr('ve_video_unlocked_toast', 'Background video unlocked'),
        'ok'
      );
    }
    el.lockVideoBtns.forEach(function (btn) {
      btn.addEventListener('click', toggleVideoLock);
    });

    // Timeline toolbar
    if (el.btnScissors) el.btnScissors.addEventListener('click', function () { toggleScissorsMode(); });
    if (el.btnSplit) el.btnSplit.addEventListener('click', splitAtPlayhead);
    if (el.btnDelete) el.btnDelete.addEventListener('click', deleteSelectedItem);
    if (el.btnCloseGaps) el.btnCloseGaps.addEventListener('click', closeAllGaps);
    if (el.btnDuplicate) el.btnDuplicate.addEventListener('click', duplicateSelectedItem);
    if (el.btnFreeze) el.btnFreeze.addEventListener('click', freezeFrameAtPlayhead);
    if (el.btnMoveLeft) el.btnMoveLeft.addEventListener('click', function () { moveSelectedClip(-1); });
    if (el.btnMoveRight) el.btnMoveRight.addEventListener('click', function () { moveSelectedClip(1); });
    if (el.btnUndo) el.btnUndo.addEventListener('click', doUndo);
    if (el.btnRedo) el.btnRedo.addEventListener('click', doRedo);
    if (el.btnZoomIn) el.btnZoomIn.addEventListener('click', function () { setTimelineZoom(tlZoom * 1.45); });
    if (el.btnZoomOut) el.btnZoomOut.addEventListener('click', function () { setTimelineZoom(tlZoom / 1.45); });
    if (el.zoomSlider) el.zoomSlider.addEventListener('input', function () { setTimelineZoom(Number(el.zoomSlider.value) || 1); });
    if (el.btnZoomFit) el.btnZoomFit.addEventListener('click', function () { setTimelineZoom(1); });
    if (el.panSlider) el.panSlider.addEventListener('input', function () { tlPan = Number(el.panSlider.value) || 0; invalidateTimelineCache(); renderTimeline(); });

    // Tab 5: Clip controls (with linked Track 3 audio rate sync & Scale/Rotation sliders)
    if (el.clipSpeed) {
      el.clipSpeed.addEventListener('pointerdown', pushUndo);
      el.clipSpeed.addEventListener('input', function () {
        var c = getActiveClip();
        if (!c) return;
        c.speed = Number(el.clipSpeed.value) || 1;
        var linkedAud = findLinkedAudioForClip(c);
        if (linkedAud) {
          linkedAud.rate = c.speed;
        }
        if (isPlaying) scheduleWebAudioPlayback(playhead);
        invalidateTimelineCache();
        syncAllUI();
        renderStage(playhead, true);
        renderTimeline();
      });
    }
    if (el.clipFraming) el.clipFraming.addEventListener('change', function () {
      var c = getActiveClip();
      if (!c) return;
      pushUndo();
      c.framing = el.clipFraming.value;
      renderStage(playhead, true);
    });
    if (el.btnRotate90) el.btnRotate90.addEventListener('click', function () {
      var c = getActiveClip();
      if (!c) return;
      pushUndo();
      c.rotation = ((c.rotation || 0) + 90) % 360;
      syncAllUI();
      renderStage(playhead, true);
    });
    if (el.btnFlipH) el.btnFlipH.addEventListener('click', function () {
      var c = getActiveClip();
      if (!c) return;
      pushUndo();
      c.flipH = !c.flipH;
      renderStage(playhead, true);
    });
    if (el.btnFlipV) el.btnFlipV.addEventListener('click', function () {
      var c = getActiveClip();
      if (!c) return;
      pushUndo();
      c.flipV = !c.flipV;
      renderStage(playhead, true);
    });
    if (el.clipScale) {
      el.clipScale.addEventListener('pointerdown', pushUndo);
      el.clipScale.addEventListener('input', function () {
        var c = getActiveClip();
        if (!c) return;
        var sc = Math.max(0.2, Math.min(3.0, (Number(el.clipScale.value) || 100) / 100));
        c.scale = sc;
        c.scaleX = sc;
        c.scaleY = sc;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.clipRot) {
      el.clipRot.addEventListener('pointerdown', pushUndo);
      el.clipRot.addEventListener('input', function () {
        var c = getActiveClip();
        if (!c) return;
        c.rotation = Number(el.clipRot.value) || 0;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.transType) el.transType.addEventListener('change', function () {
      var c = getActiveClip();
      if (!c) return;
      pushUndo();
      c.transition = el.transType.value;
      renderStage(playhead, true);
      renderTimeline();
    });
    if (el.transDur) {
      el.transDur.addEventListener('pointerdown', pushUndo);
      el.transDur.addEventListener('input', function () {
        var c = getActiveClip();
        if (!c) return;
        c.transDur = Number(el.transDur.value) || 0.5;
        syncAllUI();
        renderStage(playhead, true);
      });
    }

    // Canvas Background controls (Solid / Gradient / Smart Photo Blur)
    el.bgModeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nextMode = btn.dataset.veBgMode || 'solid';
        if (project.bgMode === nextMode) return;
        pushUndo();
        project.bgMode = nextMode;
        syncAllUI();
        renderStage(playhead, true);
      });
    });
    el.bgSwatchBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        pushUndo();
        project.bgMode = 'solid';
        project.bgColor = btn.dataset.veBgSwatch || '#050811';
        syncAllUI();
        renderStage(playhead, true);
      });
    });
    if (el.canvasBgColor) {
      el.canvasBgColor.addEventListener('pointerdown', pushUndo);
      el.canvasBgColor.addEventListener('input', function () {
        project.bgMode = 'solid';
        project.bgColor = el.canvasBgColor.value || '#050811';
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    el.bgGradBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        pushUndo();
        project.bgMode = 'gradient';
        project.bgGradient = btn.dataset.veBgGrad || 'sunset';
        syncAllUI();
        renderStage(playhead, true);
      });
    });

    // Tab 1 & Tab 3: Overlay Typography, .SRT Importer, Shapes & Stickers
    if (el.btnImportSrt) el.btnImportSrt.addEventListener('click', function () { if (el.srtInput) el.srtInput.click(); });
    if (el.btnAddText) el.btnAddText.addEventListener('click', addNewTextOverlay);
    if (el.btnUploadSticker) el.btnUploadSticker.addEventListener('click', function () { if (el.stickerInput) el.stickerInput.click(); });
    if (el.textInput) {
      el.textInput.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (ov && ov.kind === 'text') {
          if (!pendingTextUndoSnap) pendingTextUndoSnap = cloneProjectState();
          if (textUndoTimer) clearTimeout(textUndoTimer);
          textUndoTimer = setTimeout(flushPendingTextUndo, 500);
          ov.text = el.textInput.value;
          invalidateTimelineCache();
          renderStage(playhead, true);
          renderTimeline();
        }
      });
      el.textInput.addEventListener('blur', flushPendingTextUndo);
    }
    if (el.fontSelect) el.fontSelect.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov && ov.kind === 'text') {
        pushUndo();
        ov.font = el.fontSelect.value;
        renderStage(playhead, true);
      }
    });
    if (el.textFill1) el.textFill1.addEventListener('input', function () {
      var ov = getActiveOverlay();
      if (ov) { ov.fill1 = el.textFill1.value; renderStage(playhead, true); }
    });
    if (el.textFill2) el.textFill2.addEventListener('input', function () {
      var ov = getActiveOverlay();
      if (ov) { ov.fill2 = el.textFill2.value; ov.grad = true; renderStage(playhead, true); }
    });
    if (el.textStroke) el.textStroke.addEventListener('input', function () {
      var ov = getActiveOverlay();
      if (ov) { ov.stroke = el.textStroke.value; renderStage(playhead, true); }
    });
    if (el.textBg) el.textBg.addEventListener('input', function () {
      var ov = getActiveOverlay();
      if (ov) { ov.bg = el.textBg.value; if (ov.bgMode === 'none') ov.bgMode = 'pill'; renderStage(playhead, true); }
    });
    if (el.textAnim) el.textAnim.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov) { pushUndo(); ov.anim = el.textAnim.value; ov.animIn = el.textAnim.value; renderStage(playhead, true); }
    });
    if (el.textAnimOut) el.textAnimOut.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov) { pushUndo(); ov.animOut = el.textAnimOut.value || 'none'; renderStage(playhead, true); }
    });
    if (el.overlaySize) {
      el.overlaySize.addEventListener('pointerdown', pushUndo);
      el.overlaySize.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.size = Number(el.overlaySize.value) || 72;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.overlayOpacity) {
      el.overlayOpacity.addEventListener('pointerdown', pushUndo);
      el.overlayOpacity.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.opacity = Number(el.overlayOpacity.value);
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.textScale) {
      el.textScale.addEventListener('pointerdown', pushUndo);
      el.textScale.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        var sc = Math.max(0.2, Math.min(3.0, (Number(el.textScale.value) || 100) / 100));
        ov.scale = sc; ov.scaleX = sc; ov.scaleY = sc;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.textRot) {
      el.textRot.addEventListener('pointerdown', pushUndo);
      el.textRot.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.rotation = Number(el.textRot.value) || 0;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.textPosX) {
      el.textPosX.addEventListener('pointerdown', pushUndo);
      el.textPosX.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.x = Math.max(0.04, Math.min(0.96, (Number(el.textPosX.value) || 50) / 100));
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.textPosY) {
      el.textPosY.addEventListener('pointerdown', pushUndo);
      el.textPosY.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.y = Math.max(0.04, Math.min(0.96, (Number(el.textPosY.value) || 50) / 100));
        syncAllUI();
        renderStage(playhead, true);
      });
    }

    // Dedicated Image / Logo Overlay Panel
    if (el.btnAddLogo) el.btnAddLogo.addEventListener('click', function () { if (el.logoInput) el.logoInput.click(); });
    if (el.logoDropzone) {
      el.logoDropzone.addEventListener('click', function () { if (el.logoInput) el.logoInput.click(); });
      el.logoDropzone.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (el.logoInput) el.logoInput.click(); }
      });
      ['dragenter', 'dragover'].forEach(function (evName) {
        el.logoDropzone.addEventListener(evName, function (e) { e.preventDefault(); el.logoDropzone.classList.add('is-dragover'); });
      });
      ['dragleave', 'drop'].forEach(function (evName) {
        el.logoDropzone.addEventListener(evName, function (e) { e.preventDefault(); el.logoDropzone.classList.remove('is-dragover'); });
      });
      el.logoDropzone.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
          loadOverlayLogoFile(e.dataTransfer.files[0]);
        }
      });
    }
    if (el.imgSize) {
      el.imgSize.addEventListener('pointerdown', pushUndo);
      el.imgSize.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.size = Number(el.imgSize.value) || 240;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.imgOpacity) {
      el.imgOpacity.addEventListener('pointerdown', pushUndo);
      el.imgOpacity.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.opacity = Number(el.imgOpacity.value);
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.imgRadius) {
      el.imgRadius.addEventListener('pointerdown', pushUndo);
      el.imgRadius.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.borderRadius = Number(el.imgRadius.value) || 0;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.imgShadow) {
      el.imgShadow.addEventListener('pointerdown', pushUndo);
      el.imgShadow.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.shadowBlur = Number(el.imgShadow.value) || 0;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.imgScale) {
      el.imgScale.addEventListener('pointerdown', pushUndo);
      el.imgScale.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        var sc = Math.max(0.2, Math.min(3.0, (Number(el.imgScale.value) || 100) / 100));
        ov.scale = sc; ov.scaleX = sc; ov.scaleY = sc;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.imgRot) {
      el.imgRot.addEventListener('pointerdown', pushUndo);
      el.imgRot.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.rotation = Number(el.imgRot.value) || 0;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.imgPosX) {
      el.imgPosX.addEventListener('pointerdown', pushUndo);
      el.imgPosX.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.x = Math.max(0.04, Math.min(0.96, (Number(el.imgPosX.value) || 50) / 100));
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.imgPosY) {
      el.imgPosY.addEventListener('pointerdown', pushUndo);
      el.imgPosY.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.y = Math.max(0.04, Math.min(0.96, (Number(el.imgPosY.value) || 50) / 100));
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.imgBlend) el.imgBlend.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov) { pushUndo(); ov.blendMode = el.imgBlend.value || 'source-over'; renderStage(playhead, true); }
    });
    if (el.imgAnim) el.imgAnim.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov) { pushUndo(); ov.anim = el.imgAnim.value || 'none'; ov.animIn = el.imgAnim.value || 'none'; renderStage(playhead, true); }
    });
    if (el.imgAnimOut) el.imgAnimOut.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov) { pushUndo(); ov.animOut = el.imgAnimOut.value || 'none'; renderStage(playhead, true); }
    });

    // Tab 3 Sticker controls synced with selected overlay
    if (el.stickerColor) el.stickerColor.addEventListener('input', function () {
      var ov = getActiveOverlay();
      if (ov) { ov.fill1 = el.stickerColor.value; syncAllUI(); renderStage(playhead, true); }
    });
    if (el.stickerStroke) el.stickerStroke.addEventListener('input', function () {
      var ov = getActiveOverlay();
      if (ov) { ov.stroke = el.stickerStroke.value; syncAllUI(); renderStage(playhead, true); }
    });
    if (el.stickerAnim) el.stickerAnim.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov) { pushUndo(); ov.anim = el.stickerAnim.value; ov.animIn = el.stickerAnim.value; syncAllUI(); renderStage(playhead, true); }
    });
    if (el.stickerAnimOut) el.stickerAnimOut.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov) { pushUndo(); ov.animOut = el.stickerAnimOut.value || 'none'; syncAllUI(); renderStage(playhead, true); }
    });
    if (el.stickerSize) {
      el.stickerSize.addEventListener('pointerdown', pushUndo);
      el.stickerSize.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.size = Number(el.stickerSize.value) || 120;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.stickerOpacity) {
      el.stickerOpacity.addEventListener('pointerdown', pushUndo);
      el.stickerOpacity.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.opacity = Number(el.stickerOpacity.value);
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.stickerScale) {
      el.stickerScale.addEventListener('pointerdown', pushUndo);
      el.stickerScale.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        var sc = Math.max(0.2, Math.min(3.0, (Number(el.stickerScale.value) || 100) / 100));
        ov.scale = sc; ov.scaleX = sc; ov.scaleY = sc;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.stickerRot) {
      el.stickerRot.addEventListener('pointerdown', pushUndo);
      el.stickerRot.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.rotation = Number(el.stickerRot.value) || 0;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.stickerPosX) {
      el.stickerPosX.addEventListener('pointerdown', pushUndo);
      el.stickerPosX.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.x = Math.max(0.04, Math.min(0.96, (Number(el.stickerPosX.value) || 50) / 100));
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.stickerPosY) {
      el.stickerPosY.addEventListener('pointerdown', pushUndo);
      el.stickerPosY.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.y = Math.max(0.04, Math.min(0.96, (Number(el.stickerPosY.value) || 50) / 100));
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.stickerRadius) {
      el.stickerRadius.addEventListener('pointerdown', pushUndo);
      el.stickerRadius.addEventListener('input', function () {
        var ov = getActiveOverlay();
        if (!ov) return;
        ov.borderRadius = Number(el.stickerRadius.value) || 0;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.stickerBlend) el.stickerBlend.addEventListener('change', function () {
      var ov = getActiveOverlay();
      if (ov) { pushUndo(); ov.blendMode = el.stickerBlend.value || 'source-over'; renderStage(playhead, true); }
    });

    // Tab 2: VFX & Color Grading
    if (el.btnAddVfx) el.btnAddVfx.addEventListener('click', function () { addTimedVfxClip(); });
    if (el.vfxIntensity) {
      el.vfxIntensity.addEventListener('pointerdown', pushUndo);
      el.vfxIntensity.addEventListener('input', function () {
        var val = Number(el.vfxIntensity.value) || 75;
        var activeVc = selection.track === 4 ? getActiveVfxClip() : null;
        if (activeVc) activeVc.intensity = val;
        else project.vfxIntensity = val;
        syncAllUI();
        renderStage(playhead, true);
      });
    }
    if (el.btnResetColor) el.btnResetColor.addEventListener('click', function () {
      pushUndo();
      project.vfx = 'none';
      project.vfxIntensity = 75;
      project.vfxClips = [];
      if (selection.track === 4) selection = { track: 1, id: project.clips[0] ? project.clips[0].id : null };
      project.filterPreset = 'normal';
      project.bright = 100;
      project.contrast = 100;
      project.sat = 100;
      project.sharpen = 0;
      project.vignette = 0;
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
    });
    [
      [el.colBright, 'bright'],
      [el.colContrast, 'contrast'],
      [el.colSat, 'sat'],
      [el.colSharpen, 'sharpen'],
      [el.colVignette, 'vignette']
    ].forEach(function (pair) {
      var inp = pair[0];
      var key = pair[1];
      if (!inp) return;
      inp.addEventListener('pointerdown', pushUndo);
      inp.addEventListener('input', function () {
        project[key] = Number(inp.value);
        syncAllUI();
        renderStage(playhead, true);
      });
    });

    // Tab 4: Audio & Music Mixer
    if (el.btnAddAudio) el.btnAddAudio.addEventListener('click', function () { if (el.audioInput) el.audioInput.click(); });
    if (el.btnClearAudio) el.btnClearAudio.addEventListener('click', function () {
      if (!project.musicClips.length) return;
      pushUndo();
      project.musicClips = [];
      if (selection.track === 3) selection = { track: 1, id: project.clips[0] ? project.clips[0].id : null };
      if (isPlaying) scheduleWebAudioPlayback(playhead);
      syncAllUI();
      renderTimeline();
    });
    if (el.btnMuteAudioClip) el.btnMuteAudioClip.addEventListener('click', function () {
      var aud = getActiveMusicClip();
      if (!aud) return;
      pushUndo();
      aud.muted = !aud.muted;
      if (isPlaying) scheduleWebAudioPlayback(playhead);
      syncAllUI();
      renderTimeline();
    });
    if (el.btnMuteVideo) el.btnMuteVideo.addEventListener('click', function () {
      pushUndo();
      if (selection.track === 3 && selection.id) {
        var aud = getActiveMusicClip();
        if (aud) aud.muted = !aud.muted;
      } else {
        project.videoMuted = !project.videoMuted;
      }
      if (isPlaying) scheduleWebAudioPlayback(playhead);
      syncAllUI();
      renderTimeline();
    });
    if (el.vidVol) {
      el.vidVol.addEventListener('pointerdown', pushUndo);
      el.vidVol.addEventListener('input', function () {
        project.videoVol = Number(el.vidVol.value);
        if (project.videoVol > 0) project.videoMuted = false;
        syncAllUI();
      });
    }
    if (el.musicVol) {
      el.musicVol.addEventListener('pointerdown', pushUndo);
      el.musicVol.addEventListener('input', function () {
        var aud = getActiveMusicClip();
        if (aud) aud.volume = Number(el.musicVol.value);
        syncAllUI();
      });
    }
    if (el.musicFadeIn) {
      el.musicFadeIn.addEventListener('pointerdown', pushUndo);
      el.musicFadeIn.addEventListener('input', function () {
        var aud = getActiveMusicClip();
        if (aud) aud.fadeIn = Number(el.musicFadeIn.value);
        syncAllUI();
      });
    }
    if (el.musicFadeOut) {
      el.musicFadeOut.addEventListener('pointerdown', pushUndo);
      el.musicFadeOut.addEventListener('input', function () {
        var aud = getActiveMusicClip();
        if (aud) aud.fadeOut = Number(el.musicFadeOut.value);
        syncAllUI();
      });
    }
    el.sfxBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        insertProceduralSfx(btn.dataset.veSfx);
      });
    });

    // Desktop Keyboard Shortcuts (Layout-independent e.code for EN/AR)
    document.addEventListener('keydown', function (e) {
      if (el.startScreen && !el.startScreen.classList.contains('hide')) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closeStartModal();
        }
        return;
      }
      if (!el.workspace || el.workspace.classList.contains('hide')) return;
      var ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
      var mod = e.ctrlKey || e.metaKey;

      if (e.code === 'Space') { e.preventDefault(); togglePlayback(); }
      else if (e.code === 'KeyC' && !mod) { e.preventDefault(); toggleScissorsMode(); }
      else if (e.code === 'KeyS' && !mod) { e.preventDefault(); splitAtPlayhead(); }
      else if (e.code === 'KeyS' && mod) { e.preventDefault(); saveProjectFile(); }
      else if (e.code === 'KeyB' && mod) { e.preventDefault(); splitAtPlayhead(); }
      else if (e.code === 'KeyD' && mod) { e.preventDefault(); duplicateSelectedItem(); }
      else if (e.code === 'KeyZ' && mod && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if ((e.code === 'KeyY' && mod) || (e.code === 'KeyZ' && mod && e.shiftKey)) { e.preventDefault(); doRedo(); }
      else if (e.code === 'KeyM' && !mod) { e.preventDefault(); if (el.btnMuteVideo) el.btnMuteVideo.click(); }
      else if (e.code === 'KeyQ' && !mod) { e.preventDefault(); cyclePreviewQuality(); }
      else if (e.code === 'KeyF' && !mod) { e.preventDefault(); toggleStageFullscreen(); }
      else if (e.code === 'Escape') {
        if (el.monitorCard && el.monitorCard.classList.contains('is-theater')) {
          e.preventDefault();
          exitStageFullscreen();
          return;
        }
        if (el.shortcutsPopover && !el.shortcutsPopover.classList.contains('hide')) {
          el.shortcutsPopover.classList.add('hide');
          if (el.btnShortcuts) el.btnShortcuts.setAttribute('aria-expanded', 'false');
        }
        if (el.qualPopover && !el.qualPopover.classList.contains('hide')) {
          el.qualPopover.classList.add('hide');
          if (el.btnPlaybackQual) el.btnPlaybackQual.setAttribute('aria-expanded', 'false');
        }
        if (drawerOpen) closeDrawer();
        if (gizmoVisible) hideSelectionGizmo(false);
        syncAllUI();
        renderStage(playhead, true);
        renderTimeline();
      }
      else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); deleteSelectedItem(); }
      else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown') {
        e.preventDefault();
        var nudged = false;
        if (gizmoVisible) {
          var step = e.shiftKey ? 0.025 : 0.005;
          var dxN = e.code === 'ArrowLeft' ? -step : (e.code === 'ArrowRight' ? step : 0);
          var dyN = e.code === 'ArrowUp' ? -step : (e.code === 'ArrowDown' ? step : 0);
          if (selection.track === 2 && selection.id) {
            var nov = project.overlays.find(function (o) { return o.id === selection.id; });
            if (nov) {
              pushUndo();
              nov.x = Math.max(0.04, Math.min(0.96, (nov.x !== undefined ? nov.x : 0.5) + dxN));
              nov.y = Math.max(0.04, Math.min(0.96, (nov.y !== undefined ? nov.y : 0.5) + dyN));
              nudged = true;
            }
          } else if (selection.track === 1 && selection.id && !project.videoLocked) {
            var ncl = project.clips.find(function (c) { return c.id === selection.id; });
            if (ncl) {
              pushUndo();
              ncl.posX = Math.max(-0.5, Math.min(1.5, (ncl.posX !== undefined ? ncl.posX : 0.5) + dxN));
              ncl.posY = Math.max(-0.5, Math.min(1.5, (ncl.posY !== undefined ? ncl.posY : 0.5) + dyN));
              nudged = true;
            }
          }
        }
        if (nudged) {
          syncAllUI();
          renderStage(playhead, true);
        } else if (e.code === 'ArrowLeft') {
          seekPlayhead(playhead - (e.shiftKey ? 1 : 1 / 30));
        } else if (e.code === 'ArrowRight') {
          seekPlayhead(playhead + (e.shiftKey ? 1 : 1 / 30));
        }
      }
    });

    if (typeof ResizeObserver === 'function' && el.stageViewport) {
      var stageRO = new ResizeObserver(function () {
        if (el.workspace && !el.workspace.classList.contains('hide')) {
          fitStageCanvasToViewport();
        }
      });
      stageRO.observe(el.stageViewport);
    }
    function onFullscreenStateChanged() {
      refreshExpandedStageLayout();
      requestAnimationFrame(refreshExpandedStageLayout);
    }
    document.addEventListener('fullscreenchange', onFullscreenStateChanged);
    document.addEventListener('webkitfullscreenchange', onFullscreenStateChanged);
    window.addEventListener('resize', function () {
      if (el.workspace && !el.workspace.classList.contains('hide')) {
        fitStageCanvasToViewport();
        invalidateTimelineCache();
        renderTimeline();
      }
    });
    document.addEventListener('imgsfix:langchange', function () {
      populateStaticControls();
      renderRelinkBar();
      renderRecentProjects();
      syncStartPickedLabel();
      invalidateTimelineCache();
      syncAllUI();
      renderStage(playhead, true);
      renderTimeline();
    });
    window.addEventListener('beforeunload', function () {
      saveCurrentProjectToRecent();
      cleanupAllMemory();
    });
  }

  /* ============================================================================
     INITIALIZE STUDIO
     ============================================================================ */
  populateStaticControls();
  bindStageCanvasInteractions();
  bindTimelineInteractions();
  bindAllEvents();
  renderRecentProjects();
  syncStartPickedLabel();
  syncAllUI();
  requestAnimationFrame(function () {
    renderStage(playhead, true);
    renderTimeline();
  });
})();
