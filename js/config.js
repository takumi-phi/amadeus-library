// 演出・表示の調整値。演出は Amadeus と同じ値
export const VERSION = 'v0.5.0';
export const SPLASH = {
  enabled: true,           // A-UI-01 起動タイトル演出（タップ・キーでスキップ可）
  ms: 1900,
  oncePerLaunch: true,     // アプリを開くたびに1回。開いている間の再読込では出さない（sessionStorage）
};
export const BRANCH = {fadeMs: 320, scale: 1.08, enterMs: 400};   // A-UI-02 Branch Resolve
export const PAGE = 100;         // 書架に一度に並べる冊数
export const TAX = 1.1;          // バーコードと openBD の価格は税抜。台帳の定価は税込なので掛ける
// 選択肢は Notion の「蔵書台帳」と同じ
export const FIELDS = ['哲学', '数学', '物理', '化学', '文学', '語学', 'その他'];
export const FORMATS = ['紙', '電子'];
export const OWNS = ['所持', '売却予定', '売却済'];
export const WANT = '未所持';     // 台帳にない選択肢。関連をつなぐために登録した、手元にない本。CSV に入れない
export const READS = ['未読', '読書中', '読了', '参照用'];
export const DEFAULTS = {lookup: true, discover: true, sound: true};
export const SYNC = {wait: 4000, every: 300000};   // 変えてから同期するまでの間と、開いている間の間隔（ミリ秒）
export const RETRY_DAYS = 30;    // 見つからなかった書誌・書影と、関連書の検索結果を調べ直すまでの日数
