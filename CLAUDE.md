# DbStudio

DB client cá nhân trên Windows (kiểu DBeaver): exe WinForms nhúng WebView2, bên trong chạy Kestrel loopback + UI React/Monaco. Hỗ trợ PostgreSQL, Oracle, MongoDB và Redis.

Chi tiết kiến trúc, API, hành vi query, lộ trình: xem [README.md](README.md) — đọc trước khi làm tính năng mới, không lặp lại ở đây.

@TaskList/task.md

## Lệnh

- `.\scripts\dev.ps1` (Vite 5173 + API 5280 không token); `dotnet build DbStudio.sln`; `cd web; npm run typecheck` / `npm run build` (→ `src/DbStudio.Host/wwwroot`).
- Phát hành: `.\scripts\release.ps1 [-Version x] [-Notes ".."]` (`-SaveCredential` lưu tài khoản cloud một lần); `.\scripts\publish.ps1 [-FrameworkDependent]` ra `dist\`.
- Chưa có test / lint: kiểm tra sau khi sửa = `dotnet build` + `npm run typecheck`. `noUnusedLocals/Parameters` bật nên biến thừa là lỗi build.
- Chạy thử thật (kể cả exe đóng gói): `TaskList/20261127-test-ui-that/task.md`; `DBSTUDIO_DATA_DIR` đổi thư mục dữ liệu; không dùng SendKeys.
- `dotnet build` lỗi file bị khoá = app còn chạy, tắt rồi build lại.

## Bố cục

`src/DbStudio.Core` (model, `IDbProvider`, không driver) ← `src/DbStudio.Providers` (`AdoProviderBase`, Postgres, Oracle) ← `src/DbStudio.Host` (net8.0-windows: `ApiHost`, `MainForm`, `Api/DbStudioApi.cs` chứa mọi endpoint); `web/` Vite + React 19 + Tailwind v4 build vào `wwwroot`. Giữ Core sạch (không Npgsql / ODP.NET / WinForms).

## Điều dễ sai

Điều dễ sai mới ghi vào `.claude/rules/<khu vực>.md` (kiểm `paths:` có khớp file liên quan); CLAUDE.md chỉ thêm khi là bất biến của cả dự án, mỗi dòng ≤ ~200 ký tự.

Chi tiết từng khu vực (Mongo, Redis, editor, lưới / dữ liệu, app) nằm ở `.claude/rules/*.md`, tự nạp theo `paths:` khi đọc / sửa file khớp.

- UI nhúng embedded resource: sửa `web/` → `npm run build` → build lại Host. `wwwroot/` gitignore, không sửa tay.
- Contract `Models.cs` ↔ `types.ts` đồng bộ tay (JSON camelCase, enum chuỗi, `DbKind` khớp từng ký tự). Lỗi trả UI luôn là `QueryError`.
- Cell qua `AdoProviderBase.Normalize`. Server nhận 1 statement mỗi request; chạy nhiều câu là việc của UI.
- Cắt dòng / huỷ: `Cancel()` trước khi dispose reader — đừng dọn `finally` của `ExecuteAsync`. PG Manual bọc savepoint mỗi statement; `EndSavepointAsync` không được ném exception. `SessionRegistry` tự đóng cursor sau 5 phút — đừng bỏ.
- Không dùng `localStorage` (port ngẫu nhiên); cài đặt lưu server (`%APPDATA%\DbStudio`). Lỗi ghi settings / history không được làm hỏng thao tác chính.
- `MetadataSql` trả đúng 5 cột `schema, table, object_type, column, data_type`; `ObjectsSql` đúng 4 cột `schema, name, type, signature`. Bind tham số theo tên, không nối chuỗi. Oracle phải chạy được trên 11g, load metadata từng schema (đừng quét cả instance). Lỗi DDL / object trả `DdlError` / `ObjectsError`.
- Sửa dữ liệu lưới: bảng nguồn lấy từ driver (PG `DescribeResultAsync`; Oracle `oracleEdit.ts` + ROWID), `UPDATE` theo đủ PK, kiểm `recordsAffected === 1`, không PK thì không cho sửa. Nhị phân luôn hex; ô biểu thức chỉ nhận danh sách trắng. Import: một transaction, commit cuối.
- Sửa cấu trúc bảng luôn qua màn Review; không nối script dựng lại bảng vào Apply.
- Xuất / mở file: đường dẫn do hộp thoại server trả về, đừng nới kiểm tra `/export`, `/files/save`.
- MongoDB: lỗi mã `Script` chỉ gắn trước khi gửi gì lên server; giữ sandbox Jint; `deleteOne/Many` không filter phải báo lỗi; mã `TransactionsUnavailable` UI dựa vào.
- Redis: không bao giờ `KEYS *`; danh sách `Refused` không nới; xoá hàng loạt luôn `confirm` kèm số key.
- UI: sidebar là một cây cuộn chung (`TREE_STICKY_TOP` 36px, không `overflow-hidden` lên phần bọc cây); không lưu phiên trước khi đọc xong phiên cũ (`refRestored`); `dt-sql-parser` chỉ import trong `parser.worker.ts` và giữ regex fallback; không `import 'monaco-editor'` trần; Format SQL chỉ đổi khoảng trắng / hoa thường keyword; tách statement đổi thì chạy `node TaskList/20261119-statement-tai-con-tro/statements.check.ts`.
- Build gọn: không bật `PublishReadyToRun`; thêm thứ cần WPF sẽ lỗi lúc chạy.
- Phát hành: tăng `<Version>` + mục `CHANGELOG.md` + commit + push `main` (hook `pre-push` tự release). `.ps1` thuần ASCII. Link / mật khẩu update, stats không vào repo.
- Thêm loại DB: theo checklist mục 10 README (C#, `types.ts`, `ConnectionDialog.tsx`, DI trong `ApiHost.Build`).

## Bất biến bảo mật

- Kestrel chỉ listen `IPAddress.Loopback`; mọi `/api/*` cần header `X-DbStudio-Token` (chỉ `--dev` mới bỏ).
- Password chỉ ở dạng plain trong RAM; ghi đĩa qua DPAPI `CurrentUser`; API chỉ trả `ConnectionDto` (`hasPassword`), không bao giờ trả password. Không log SQL kèm connection string/password.
- Dữ liệu người dùng nằm ở `%APPDATA%\DbStudio\connections.json` — không đụng tới file thật khi thử nghiệm (đặt `DBSTUDIO_DATA_DIR` sang thư mục tạm).

## Quy ước code

- **Tiền tố biến** áp dụng cho biến local, tham số, private field (`_strFile`, `_dicCache`), lambda param, biến catch, React state/ref/props dữ liệu. Bảng tiền tố đang dùng: `str` `int` `lng` `dec` `bool` `dt` `guid` `enm` `obj` `lst` (List/IEnumerable) `arr` (mảng) `dic` (Dictionary/Map/Record) `hs` (Set) `fn` (delegate/hàm truyền vào) `ref` (React ref). State: `[objRun, setObjRun]`.
- **Không gắn tiền tố:** tên type/method/hàm (kể cả arrow function `execute`, `reload`, props callback `onSave`, `loadMetadata`), public property và record positional member (là contract JSON + định dạng `connections.json`), field của interface trong `types.ts`, hằng số (`const`, `static readonly`, `UPPER_CASE` cấp module).
- Tham số Minimal API bind theo tên: route dùng `{guidId:guid}` khớp tên tham số; query string giữ tên public bằng `[FromQuery(Name = "refresh")] bool? boolRefresh`.
- C#: file-scoped namespace, `sealed` mặc định, record cho DTO, raw string literal cho SQL, async nhận `CancellationToken` tới tận driver.
- UI: functional component, không `any`, Tailwind v4 utility + class dùng chung trong `web/src/index.css` (`btn`, `field`, `icon-btn`, `segmented`, `status-dot`, `toolbar-sep`) — các class này nằm trong `@layer components`, đừng đưa ra ngoài layer vì utility sẽ không ghi đè được. Icon lấy từ `web/src/components/icons.tsx` (SVG tự vẽ, thêm icon mới vào đó, không cài thư viện icon). Monaco bundle local, không dùng CDN.
- Comment và chuỗi hiển thị trong code đang bằng tiếng Anh, ngắn gọn; README bằng tiếng Việt.
