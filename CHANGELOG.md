# Changelog

Mỗi bản phát hành một mục, bản mới nhất ở trên. Nội dung của mục là phần ghi chú hiện trong app khi có bản mới (Help → Check for updates), nên viết ngắn gọn cho người dùng đọc.


## 1.1.22 — 2026-12-10

- Open in editor của procedure / function: tham số chuỗi, mảng không có giá trị mặc định giờ điền `NULL` thay cho `'text'` / `1`, hết lỗi `22P02` khi store ép chuỗi sang danh sách id

## 1.1.21 — 2026-12-10

- Open in editor của procedure / function: sinh script chạy trần được để debug từng câu (bôi chạy từng CTE), không còn lỗi cú pháp ở `IF` / `RAISE`
- Tham số được thay bằng giá trị mặc định hoặc giá trị mẫu, biến được thay bằng biểu thức gán cho nó, tên gốc ghi trong comment ngay cạnh
- Code thủ tục (`IF`, gán biến, `RETURN`, cursor rỗng) giữ lại dạng comment; có `INSERT` / `UPDATE` / `DELETE` thì cảnh báo ở đầu script
- Oracle: script tự đặt schema của store nên không còn ORA-00942 với bảng viết không kèm schema

## 1.1.20 — 2026-12-10

- View → Theme: 10 bộ màu (System, Light, Paper, Solar Light, Dark, Midnight, Nord, Mocha, Forest, Graphite), đổi ngay cả màu tô SQL trong editor
- View → Interface font / Editor font: chọn font cho giao diện và cho editor + lưới dữ liệu (chỉ liệt kê font máy đang có)
- Phóng to / thu nhỏ cả cửa sổ: Ctrl+=, Ctrl+-, Ctrl+0 hoặc Ctrl + lăn chuột (50% - 200%)
- Theme, font và mức zoom được nhớ cho lần mở sau; hộp thoại thông báo cũng theo màu theme

## 1.1.19 — 2026-12-10

- Gợi ý câu lệnh mới cho Oracle và PostgreSQL: `addcol` (thêm cột), `crtab` (tạo bảng), `crfn` (tạo function), `crproc` (tạo store trả cursor)
- Thư mục connection: chuột phải → New connection here…, hoặc bấm nút + ở góc phải dòng thư mục; connection lưu xong nằm luôn trong thư mục đó
- Cây object: nút reload ở góc phải dòng schema, dòng nhóm và dòng bảng / function khi rê chuột
- Chạy CREATE / ALTER / DROP trong editor xong thì cây và gợi ý tự cập nhật (tab Manual trên PostgreSQL: sau khi Commit)
- Kết quả chạy hiện kiểu `200 rows fetched - 0.066s (0.007s fetch), on 2026-12-10 at 09:15:42`; tab Messages cũng có thời gian từng câu
- PostgreSQL: sửa lỗi không hiện số dòng cạnh tên bảng trên server không hỗ trợ XML
- Đầu tab bảng hiện số dòng ước lượng cạnh nút Count rows; dòng schema trên cây hiện số bảng thay cho tổng mọi object
- Giảm RAM: tắt tăng tốc GPU của phần giao diện, bộ phân tích SQL tự nghỉ sau 2 phút không gõ

## 1.1.18 — 2026-12-07

- Thư mục connection: chuột phải → Color / Icon để đặt màu (8 màu) và icon (9 kiểu) cho thư mục; thư mục con chưa đặt màu thì theo màu thư mục cha
- Thư mục mới ở cấp ngoài cùng tự nhận màu kế tiếp; thư mục đang mở hiện icon thư mục mở, số connection bên trong tô theo màu thư mục
- Các chỗ đang chờ tải (Loading…) có vòng xoay; nút Refresh xoay khi đang tải, chấm trạng thái connection nhấp nháy khi đang kết nối

## 1.1.17 — 2026-12-04

- Danh sách connection: tạo thư mục để gom connection (chuột phải → thư mục mới), lồng được nhiều cấp
- Kéo thả connection hoặc thư mục vào thư mục khác (hoặc ra cấp ngoài cùng), cũng chuyển được qua menu chuột phải
- Đổi tên, xoá thư mục (connection bên trong chuyển lên một cấp, không bị xoá); trạng thái mở / đóng thư mục được nhớ lại

## 1.1.16 — 2026-12-02

- Enter ở cuối câu SELECT đã viết xong mà chưa có dấu ; thì tự thêm ; cho câu đó; gõ tiếp WHERE / AND / ORDER… ở dòng dưới thì dấu ; tự gỡ, Ctrl+Z cũng gỡ được
- Gập dòng: Enter sau dấu ⋯ của câu SELECT đang gập cũng tự thêm dấu ; còn thiếu, nhóm vẫn gập

## 1.1.15 — 2026-12-02

- Gập dòng: bấm gập ở dòng SELECT là đóng cả câu query đó (kể cả subquery và các câu viết liền không có dấu ;)
- Gập dòng: con trỏ nằm sau dấu ⋯ của dòng đang gập, gõ tiếp thì chữ nối vào cuối câu query, Enter thì thêm dòng mới bên dưới mà nhóm vẫn gập; mở nhóm ra thì con trỏ về chỗ cũ
- Thẻ thông tin bảng gọn lại theo nội dung: 3 cột Column / Type / Comment, comment dài tự xuống dòng, kiểu dữ liệu viết gọn (varchar, timestamp…), luôn mở phía dưới chữ
- Thẻ thông tin bảng hiện đủ mọi cột (không còn dòng "… more") và chờ đọc comment lâu hơn với bảng lớn thay vì hiện bản thiếu comment
- Oracle: gợi ý thêm ROWNUM, ROWID, SYSTIMESTAMP, DUAL, DECODE, NVL2, TRUNC, CONNECT BY…; bỏ các từ không chạy trên 11g (LIMIT, OFFSET, FETCH FIRST…)
- Tên hàm trong editor có màu riêng (NVL(...), TO_CHAR(...), function tự viết), kể cả ROWNUM, SYSDATE, NEXTVAL

## 1.1.14 — 2026-12-01

- Lưới kết quả: rê chuột lên tiêu đề cột, bấm kính lúp (hoặc chuột phải → Show another column here…) rồi gõ tên cột để cột đó hiện vào đúng chỗ ấy; hai cột đổi chỗ cho nhau
- Nút Reset columns ở góc phải dưới lưới để về thứ tự cột ban đầu
- Export data của lưới (Excel / CSV) xuất cột theo thứ tự đang hiện
- PostgreSQL, tab Manual: `call` / `exec` / `select store(...)` trả refcursor cũng ra thẳng dữ liệu; cursor được đóng sau khi đọc nên chạy lại cùng tên cursor không còn lỗi

## 1.1.13 — 2026-12-01

- PostgreSQL: chạy store bằng `call` / `exec` được: `exec` hiểu như `call`, `call` vào function tự chạy thành SELECT, store trả refcursor ra thẳng dữ liệu (tab Auto-commit)
- Tab Data của collection MongoDB: ô `find` để lọc document, nối được `.sort()` / `.limit()`, có gợi ý field, toán tử `$…` và tô màu
- Danh sách gợi ý trong editor: thêm khung chi tiết bên cạnh (cột: kiểu, NULL, khoá chính, comment; bảng: danh sách cột), kiểu dữ liệu hiện ngay trên từng dòng gợi ý
- Gõ đúng alias của bảng (vd `u`) hiện thẻ thông tin bảng ngay dưới chữ đó; gõ thêm dấu chấm mới ra danh sách cột
- Thẻ thông tin bảng hiện đủ mọi cột (cuộn được) và có thêm dòng comment của bảng
- Gõ tên cột trần thì cột xếp trên keyword trong danh sách gợi ý

## 1.1.12 — 2026-11-30

- Tab Data của bảng: ô WHERE để lọc dữ liệu ngay trên DB (PostgreSQL, Oracle), gõ điều kiện rồi Enter; chỉ gõ ORDER BY cũng được
- Ô lọc có gợi ý cột, toán tử, AND / OR / ORDER BY (Ctrl+Space để mở) và tô màu tên cột, keyword, chuỗi, số
- Cuộn tải tiếp, sửa ô và Export… đều theo điều kiện đang lọc

## 1.1.11 — 2026-11-27

- Chạy nhiều câu lệnh: câu không trả dòng (CREATE, INSERT, UPDATE…) gộp vào một khung Messages thay vì mỗi câu một tab; mỗi dòng có dấu thành công / lỗi, số dòng ảnh hưởng, thời gian, thông báo lỗi
- Thanh trạng thái tách thời gian query: execute (DB chạy), fetch (đọc dòng), app, render (vẽ lưới); rê chuột để xem chú thích (PostgreSQL, Oracle)
- Lịch chọn ngày: bấm Today ghi luôn ngày hôm nay vào ô

## 1.1.10 — 2026-11-27

- Cuộn tới cuối lưới là tải tiếp các dòng kế, không chạy lại câu lệnh và không còn giới hạn 100.000 dòng (PostgreSQL, Oracle); nút More rows đọc tiếp 10.000 dòng
- Tab Data của bảng: rời tab rồi quay lại vẫn cuộn tải tiếp được
- Sửa lỗi nút Export data dưới lưới bấm không hiện menu Excel / CSV
- Oracle: đọc dữ liệu nhanh hơn với bảng nhiều cột rộng và cột CLOB / BLOB
- Hiện output của câu lệnh: DBMS_OUTPUT (Oracle), RAISE NOTICE (PostgreSQL); Oracle chạy được EXEC proc(...)
- Câu lệnh có :tên hoặc &tên: hỏi giá trị trước khi chạy
- Explain plan: nút Explain hoặc Ctrl+Shift+E
- Tab Source: lỗi compile được gạch đỏ ngay tại dòng lỗi
- Lưới: kéo đổi độ rộng cột, chuột phải tiêu đề để ghim / ẩn cột, Ctrl+F tìm trong lưới, tổng Count / Sum / Avg của vùng chọn, khung Value xem cả giá trị ô
- Connection → Find object… (Ctrl+Shift+O): tìm bảng, view, store theo tên trên mọi schema
- Connection → Sessions and locks…: xem session, session đang bị khoá, Kill session
- Bản cài nhỏ hơn: 94 MB còn 69 MB

## 1.1.9 — 2026-11-26

- Lưới kết quả: giữ Ctrl để chọn thêm nhiều vùng ô rời nhau, Ctrl+C chép tất cả
- Lưới kết quả: kéo chuột ở cột số dòng để chọn nhiều dòng; chọn một dòng rồi Ctrl+C chép cả dòng
- Lưới kết quả: Ctrl+V dán dòng / vùng ô đã copy (kể cả từ Excel) vào các ô sửa được, ví dụ dán vào dòng mới; bấm Save mới ghi

## 1.1.8 — 2026-11-26

- Lưới kết quả: chuột phải → Generate script as → INSERT / WHERE IN () / WHERE AND OR / UPDATE, ra tab SQL, file hoặc clipboard (UPDATE tìm theo khoá chính)
- Lưới kết quả: chọn vùng ô bằng kéo chuột, Shift + click hoặc Shift + mũi tên; Ctrl+C chép đúng vùng đó
- Rê chuột lên cột hiện kiểu đầy đủ, NOT NULL, khoá chính và comment; thẻ của bảng liệt kê cột kèm kiểu và comment
- Ctrl + click (hoặc F12) vào tên cột mở bảng chứa cột đó
- Tab Source của store có gợi ý, hover, Ctrl + click và Alt + click như tab SQL
- Tab kết quả hiện tên câu query in đậm tách khỏi số dòng (vd SELECT cm_voucher · 11 rows)
- Chấm trạng thái của connection hết đỏ sau khi Retry thành công

## 1.1.7 — 2026-11-26

- Store (procedure / function / package): sửa code ngay ở tab Source rồi Save (Ctrl+S), có Undo / Redo / Comment; Oracle compile lỗi thì báo và mở tab Errors
- Store: Open in editor mở bản debug của thân store - tham số thay bằng giá trị mẫu (ngày là hôm nay) kèm comment tên tham số, chạy được từng câu query
- Form Execute tự điền giá trị default của tham số
- Oracle: dòng đầu của Source hiện đủ SCHEMA.TÊN, hết khoảng trống thừa
- Khung kết quả: mũi tên lên / xuống và nút ✕ trên thanh chia để ẩn hoặc phóng to; khi chạy query có thanh chạy, số giây và nút Stop
- Tab: kéo thả để đổi thứ tự, dấu ● trên tab chưa lưu
- Connection: icon chỉ có màu khi đã kết nối, Disconnect ngắt cả connection và thu gọn cây, trạng thái sidebar khớp với thanh công cụ
- Connection: menu chuột phải (Connect, Disconnect, New SQL tab, Refresh, Edit, Delete), nút Edit cạnh nút Reload
- Form connection: nút con mắt để xem mật khẩu đang gõ
- Thanh công cụ editor: Undo / Redo, nút Comment và Format có chữ
- Version hiện trên thanh tiêu đề cửa sổ
- Hộp hỏi / thông báo theo màu của app, không còn hiện địa chỉ 127.0.0.1
- Chuỗi trong nháy đơn màu cam nhạt thay cho đỏ

## 1.1.6 — 2026-11-26

- Để thống kê người dùng, mỗi ngày một lần app báo về máy chủ update: tên đăng nhập Windows, tên máy, địa chỉ IP và version (form Updates có ghi rõ)

## 1.1.5 — 2026-11-25

- Editor tự xuống hàng khi dòng dài hơn khung (View → Word wrap hoặc Alt+Z để tắt / bật, nhớ qua lần tắt app)
- Alt + click thêm một con trỏ tại chỗ bấm, bấm lại vào con trỏ đó để bỏ (Alt + kéo vẫn là chọn khối cột)

## 1.1.4 — 2026-11-25

- Gợi ý tự bật lại sau mỗi lần gõ hoặc xoá (gõ sai, xoá đi gõ lại không cần Ctrl+Space nữa)

## 1.1.3 — 2026-11-25

- Nút Update and restart dùng được cả khi file exe không tên DbStudio.exe (vd file tải từ cloud DbStudio-1.1.2.exe)
- Form Updates báo rõ lý do khi bản đang chạy không tự update được

## 1.1.2 — 2026-11-25

- Editor: chọn khối cột để sửa đồng loạt (Alt + kéo chuột, Alt + Shift + mũi tên), Ctrl + click thêm con trỏ
- Ctrl+F / Ctrl+H mở tìm / thay thế của editor kể cả khi đang đứng ở lưới hay cây
- Thanh công cụ có ô chọn connection: đổi connection của tab mà vẫn giữ nội dung đang gõ
- Giữ phiên làm việc: tắt app mở lại vẫn còn các tab editor và nội dung chưa lưu (giữ 7 ngày)
- Gợi ý: sau WHERE / ON chỉ còn alias và cột của các bảng trong câu lệnh, cột hiện kèm alias (PS.STOREID), chọn alias thì ra cột của nó
- Gợi ý: sau tên bảng / alias là WHERE, JOIN… thay vì danh sách bảng
- Gợi ý: sau FROM / JOIN có cả tên schema (chọn MASTERDATA thì ra bảng của nó)
- Hết giật khi gõ trên schema lớn (gợi ý sau FROM / JOIN không còn quét lại toàn bộ danh sách bảng)
- PostgreSQL: snippet chèn keyword chữ thường (Oracle vẫn in hoa)
- Thanh công cụ không còn bị cắt trên màn hình nhỏ

## 1.1.1 — 2026-11-25

- Form Updates hiện ngày phát hành của bản trên thư mục update
- Form Updates hiện ngày của bản đang chạy ngay dưới dòng Author
- Bản đầu tiên phát hành tự động khi push (để thử nút Update and restart)

## 1.1.0 — 2026-11-25

- Bản phát hành đầu tiên qua kênh update
- Tự update: Help → Check for updates (tải bản mới, kiểm SHA-256, thay exe, mở lại)
- Sidebar là một cây cuộn chung: connection là nút gốc, một ô lọc, icon theo loại DB, số dòng cạnh tên bảng
- Chấm trạng thái kết nối trên mỗi connection, lỗi kết nối hiện popup kèm Retry / Edit connection
- Form connection: chọn loại DB bằng thẻ, thanh chạy và thông báo khi Test connection
- Lưới: chữ to hơn, sửa cột nhị phân dạng hex, sửa cột object / array của MongoDB, mở ô bị khoá để copy
- Redis: thêm key, xoá một key / các key đã chọn / cả thư mục theo prefix
- Exe nén bên trong: 94 MB thay vì 224 MB
