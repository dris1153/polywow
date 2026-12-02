# Brainstorm: UI/UX revamp (2026-12-02)

## Problem
Dashboard hiện tại (5 trang, phase 7) đúng chức năng nhưng: thiếu bản sắc, điều tra sâu phải nhảy qua nhiều trang, không có "tua lại" hay hồ sơ từng cặp, không có tính cách. Mục tiêu: dễ quan sát/điều tra, gọn, sang, pha chút funny/gamefi.

## Quyết định đã chốt (với user)
| Hạng mục | Chọn |
|---|---|
| Cách dùng chính | **Điều tra sâu** (không phải liếc nhanh) |
| Phong cách | Mission control sang trọng, dark-first |
| Màu nhấn | Obsidian + **vàng champagne** (1 màu nhấn; xanh/đỏ/cam chỉ cho ngữ nghĩa) |
| Game hóa | **Kỷ luật & an toàn**, KHÔNG thưởng lãi/lỗ (cả 4 chiến lược trượt gate; thưởng PnL = khen hệ thống chưa có edge + khuyến khích đuổi lệnh) |
| Funny | Mascot nhỏ (cáo) + microcopy dí dỏm, có chế độ "Quiet" tắt |
| Lõi điều tra | Hồ sơ cặp (why-trace) + Tua lại chu kỳ + Ctrl+K |
| Bố cục | **A. Cockpit master-detail** |
| Phạm vi | Redesign đầy đủ trên cùng stack, **v1 gọn, bổ sung sau** |
| Ngoài desktop | v1: responsive xem điện thoại + thông báo trong tab. Sau: theme sáng, so sánh 2 bên, âm thanh |

## Tham chiếu (Uizze), lấy gì
- **NetPulse** (dark teal): thẻ "sức khỏe" lớn có vòng điểm + câu chào + alert list + chart LIVE, dải mini-bar WAN/INFRA. -> Hero "System health + verdict" của trang chủ.
- **Rybbit Funnels**: từng bước có thanh, "138 dropped here · 83.1%", median time, so sánh kỳ trước. -> Phễu có "dropped here" và so với chu kỳ trước.
- **Bisonflow** (dark, accent ấm amber/vàng, Geist, sidebar + stat cards + bảng dày): nền tảng cho shell, bảng, badge trạng thái.
- **Metryo** (đen sâu, Space Grotesk + Space Mono, nhãn mono nhỏ, pill "LIVE DEMO"): cảm giác "terminal sang", nhãn mono, pill trạng thái.
- **Homarr** (widget lưới, điều khiển có xúc giác): nút Pause/Kill dạng điều khiển to, chắc.
- **Plausible**: dải chỉ số trên cùng + 1 chart chủ đạo, sạch.
- **Monzo / Apple Card**: minh họa thân thiện, thẻ bo lớn; dùng cho tinh thần mascot/empty-state, không sao chép.
- Không tìm được tham chiếu GameFi-trading thật; tinh thần game sẽ tự thiết kế ở dạng HUD tiết chế.
- Fonts (Uizze, có ghi giấy phép): Martian Signal (grotesk kỹ thuật), Hedvig Brand (sans+serif), Hyacinth (serif gọn). Không có animated icon phù hợp -> mascot tự vẽ SVG.

## Hướng thiết kế
**Tokens**: nền obsidian (~#0B0C0E, lớp panel/raised nâng dần), chữ ngà, **champagne ~#C9A96E** chỉ cho tiêu đề, vòng focus, selection, vòng điểm. Ngữ nghĩa: long xanh lục, short đỏ san hô, **veto = cam đồng** (khác hẳn vàng champagne để không lẫn), reject xám, lỗi đỏ. Mỗi màu ngữ nghĩa luôn kèm icon/nhãn (không chỉ màu).
**Chữ**: serif hiển thị cho tiêu đề/verdict (sang), sans cho thân, **mono cho mọi con số và nhãn nhỏ** (căn dọc, dễ so). Tự host (CSP `default-src 'self'`).
**Bề mặt**: viền 1px mảnh, glow champagne rất nhẹ khi hover/active, không đổ bóng nặng.

## Bố cục A (cockpit)
```
+------+--------------------------------------------------+
| rail | cycle scrubber: ◀ 19:00 20:00 [21:00] ▶  (live)   |
| Home +------------------+-------------------------------+
| Pairs| FUNNEL (chip)    | PAIR DOSSIER                  |
| Pos. | 190>80>80>2>2    |  ETH-USDT  short  score 74    |
| Log  | ---- list ----   |  candle + markers + lines     |
| Gate | ETH  74  veto    |  WHY TRACE (dọc):             |
|      | SOL  63  ok      |   ✓ universe  live            |
| fox  | filter bar       |   ✓ liquidity $24M ≥ $5M      |
+------+------------------+   ✗ filter funding 0.07% > .05|
                          +-------------------------------+
```
- Rail trái: Home / Pairs / Positions / Log / Gate + trạng thái engine, env badge (LIVE viền đỏ), mascot ở chân.
- Scrubber: mọi panel theo chu kỳ đang chọn; "live" = chu kỳ mới nhất. Dùng `/api/cycles` + `/api/cycle` (đã có, giữ 30 ngày), **không cần backend**.
- List trái: mọi cặp của chu kỳ, sắp theo "đi xa nhất" trong phễu, lọc theo stage/lý do. Click -> dossier phải (không đổi trang). Funnel chip bấm = lọc list.
- Dossier: **why-trace** từng bước giá trị thực vs ngưỡng + chart 1H (đã có marker/price line) + khối AI (Jev/LLM) + timeline quyết định của cặp.
- Ctrl+K: nhảy cặp/trang/hành động (Pause, Resume, Scan now), Kill vẫn bắt gõ `KILL`.

## Game hóa kỷ luật (không PnL)
- **Live License** (khóa 🔒): tiến độ = số điều kiện gate đã đạt (hiện 0-2/8 FAIL). Copy hài mà đúng: "Giấy phép hành nghề: chưa cấp. Gate đang trượt, bot ở lại sân tập (demo)."
- **Safety shield**: sáng khi mọi giới hạn rủi ro còn nguyên (không halt, mọi vị thế đều có SL trên sàn); vỡ khi halt/kill.
- **Chuỗi sạch**: số chu kỳ liên tiếp không lỗi dữ liệu / không AI lỗi.
- **Huy hiệu mốc**: "AI cứu N lệnh xấu" (từ shadow, chỉ hiện khi đủ mẫu >= 50), "Lệnh demo đầu tiên", "7 ngày không lỗi". Tuyệt đối không có huy hiệu theo lãi.
- Mascot cáo (SVG inline, vài trạng thái): ngủ (chop/shock/unknown), đánh hơi (đang scan), cảnh giác (có candidate), khiên (halted), buồn (API lỗi). Toggle "Quiet mode" thay bằng chấm trạng thái.
- Microcopy ví dụ: chop -> "Thị trường đang ngủ gật. Không ai bị đụng đến."; veto -> "AI lắc đầu: kháng cự sát mũi."; kill -> "Đã rút phích. Vị thế đã đóng."

## Motion (kết hợp skill transitions-dev / frontend-design khi làm)
Tokens thời lượng/easing dùng chung; số "tick" khi đổi; phễu có xung chảy khi đang scan; scrubber trượt có quán tính; dossier trượt vào; vòng điểm vẽ nét; tôn trọng `prefers-reduced-motion`. Không animation trên mỗi lần poll dữ liệu (chỉ khi giá trị đổi).

## Kỹ thuật
Giữ React 19 + Tailwind v4 + Lightweight Charts v5 + hash router (mở rộng `#/pair/X?cycle=ID`). Thêm: font tự host (Fontsource hoặc kit Uizze), có thể 1 lib command palette nhỏ hoặc tự viết. Mascot/icon = SVG inline. Chart cần retheme (champagne cho nến phụ/đường, màu theo token).
**Backend**: tối thiểu 1 thay đổi nhỏ: đưa `threshold` vào `metrics` của event liquidity/filter để why-trace vẽ thanh giá trị-vs-ngưỡng chính xác (hiện chỉ có trong chuỗi `reasonText`). Không đổi gì khác.
**Mobile v1**: rail thành thanh dưới, list/dossier thành bottom-sheet, trọng tâm: trạng thái, vị thế, Pause/Kill. **Thông báo**: Notification API trong tab (candidate/halt/kill/lỗi); push khi đóng tab cần service worker + VAPID = ngoài phạm vi.

## Phân kỳ và công sức (~4-5 ngày)
1. Design system (tokens, font, primitives, shell/rail, theme chart) ~1d
2. Trang chủ: hero verdict + funnel + scrubber + list ~1d
3. Pair dossier (why-trace + chart + AI) ~1d
4. Positions / Log / Gate restyle + Ctrl+K ~1d
5. Mascot + microcopy + game HUD + motion polish ~0.5d
6. Responsive điện thoại + thông báo trong tab ~0.5d
Sau v1: theme sáng, so sánh 2 cặp/2 chu kỳ, âm thanh.

## Rủi ro
- Vàng champagne vs cam veto dễ lẫn -> tách hue, luôn kèm icon/nhãn; kiểm tra tương phản.
- Mascot dễ sến -> nhỏ, có Quiet mode, không chặn thông tin.
- Scrubber + dossier phức tạp state -> một store theo `cycleId`, URL là nguồn sự thật.
- Chart retheme + motion có thể nặng -> `series.update` như hiện tại, tránh animation lặp.
- Why-trace cần metrics đủ: nếu thiếu threshold thì rơi về `reasonText`.
- Gate hiện FAIL nên "License" luôn khóa; coi là thông điệp trung thực, không phải lỗi hiển thị.

## Câu hỏi còn mở
- Chọn font cuối (Uizze kit vs Fontsource): cần xem mẫu thật khi làm.
- Tên/mascot: cáo mặc định, đổi được nếu bạn muốn (robot nhỏ?).
- Đồng ý sửa nhỏ backend (threshold trong metrics)?

## Bước tiếp
Tạo implementation plan 6 giai đoạn ở trên (`/ck:plan` với report này), rồi làm từng phase, mỗi phase có ảnh chụp kiểm tra 1440 / 1024 / điện thoại.
