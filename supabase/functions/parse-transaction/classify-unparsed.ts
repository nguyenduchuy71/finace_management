// Gợi ý loại cho tin KHÔNG parse được (unparsed_messages.suggested_kind), để hộp
// "Chưa phân loại" ẩn quảng cáo. Chỉ là GỢI Ý — user chốt `kind` khi xử lý.
//
// Thiết kế ưu tiên RECALL: giao dịch thật bị gắn 'promo' là bị giấu khỏi user,
// còn quảng cáo lọt vào hộp chỉ tốn một cú bấm. Vì vậy thứ tự xét:
//   card_reminder -> transaction -> promo (cần tín hiệu marketing rõ) -> unknown.
// Đo trên 99 tin thật (21/10/2026): xem classify-unparsed.test.ts.
// Input phải đã qua normalizeInput() (NFC).

export type SuggestedKind = 'transaction' | 'card_reminder' | 'promo' | 'unknown'

// Nhắc sao kê / dư nợ / số tiền tối thiểu của THẺ TÍN DỤNG — có dấu hoặc không dấu (HDBank gửi cả hai).
// Hoá đơn điện/nước KHÔNG thuộc nhóm này (vào PROMO, quyết định 2026-12-21).
// Khoảng cách giữa "thanh toán" và "tối thiểu" chặn trong một dòng, có giới hạn (không backtracking dài).
const CARD_REMINDER = new RegExp(
  [
    'Dư nợ (?:cuối kỳ|sao kê)',
    'sao kê thẻ',
    'Thông báo sao kê',
    'sao ke \\d{1,2}/\\d{1,2}',
    'thanh to[aá]n[^\\n]{0,40}?t[oố]i thi[eể]u',
    't[oố]i thi[eể]u[^\\n]{0,40}?thanh to[aá]n',
    'đảm bảo số dư trích nợ',
  ].join('|'),
  'i',
)
// "Tổng dư nợ" đứng một mình chỉ xét SAU giao dịch: tin chi tiêu thẻ hay kèm dòng dư nợ ở cuối.
const CARD_REMINDER_WEAK = /T[oổ]ng d[uư] n[oợ]/i

// Số tiền CÓ DẤU kèm đơn vị: "-48.750 đ", "+10,000 VND", "+  VND 10,000", "-10,000\n".
// Loại "+2,2%/năm" (có %) và "+10,000 điểm" (đ là chữ cái đầu của từ khác).
// Cùng quy tắc với SIGNED trong src/utils/unparsed-suggest.ts (khác runtime, không import chéo
// được) — sửa một bên thì sửa cả bên kia.
const SIGNED_AMOUNT =
  /(?:^|[\s:(])[+-]\s*(?:VND\s*\d[\d.,]{2,}|\d[\d.,]{2,}\s*(?:VND|đ(?![a-zà-ỹ])|\n))/im

// Nhãn chỉ xuất hiện trong thông báo biến động thật.
const TX_LABELS = new RegExp(
  [
    'Số tiền(?: GD)?:\\s*[+-]?\\d',
    'Giao dịch:\\s*[+-]\\d',
    'Phát sinh\\s*[+-]',
    'thay đổi\\s*[+-]',
    'vừa (?:tăng|giảm)\\s+\\d',
    'biến động số dư',
    'đã thanh toán\\s+[\\d.,]+\\s*(?:VND|đ)',
    'thanh toán thành công cho .{1,80}? với số tiền',
    // Bổ sung 2026-12-21: dạng chưa có parser (ACB, BIDV, HDBank, Eximbank, Sacombankpay, MoMo, push Wallet).
    'thay [dđ][oổ]i s[oố] d[uư]', '[+-] \\d{1,3}(?:,\\d{3})+ luc', '[dđ][uư][oợ]c ghi c[oó]', 'thanh toan du no',
    'thanh toán thành công (?:số tiền )?[\\d.,]+\\s*(?:VND|đ)', 'được thanh toán\\s+[\\d.,]+\\s*(?:VND|đ)',
    'Chuyển [\\d.,]+\\s*VND vào thẻ', 'hoàn số tiền', '[dđ][uư][oợ]c ho[aà]n ti[eề]n',
    'hoàn tiền\\s+[\\d.,]+\\s*(?:VND|đ|₫)',
    // Đã thành công + số tiền: thắng mọi từ khoá promo (Apple Pay, xác thực, bảo hiểm...) — recall.
    '(?:thành công|được chấp nhận)[^\\n]{0,80}?\\d{1,3}(?:[.,]\\d{3})+\\s*(?:VND|đ|₫)',
    '(?:đã|vừa) (?:nhận|góp)(?: số tiền)?\\s+[\\d.,]+\\s*(?:đ|₫)', 'Nhận tiền chuyển khoản',
    'Giao dịch được chấp nhận', '\\[(?:Nhận|Rút) tiền\\]', 'Giao dịch chuyển [\\d.,]+\\s*(?:đ|₫|VND)',
    '(?:^|\\n)[+-]\\d{1,2} VND(?:\\n|$)',
  ].join('|'),
  'i',
)

// Tín hiệu marketing: emoji/ký hiệu trang trí hoặc từ khoá kêu gọi.
const PROMO = new RegExp(
  [
    '\\p{Extended_Pictographic}',
    'ưu đãi', 'lãi suất', 'giảm (?:đến|ngay|\\d)', 'voucher', 'khám phá', 'ngay!', 'mở thẻ',
    'tiết kiệm', 'đăng ký', 'trả góp', 'hoàn (?:tiền|\\d)', 'tặng', 'quà', 'sinh lời',
    'chúc mừng', 'cập nhật', 'https?://', 'điểm', 'vay ', 'trái phiếu', 'xem ngay',
    // Bổ sung 2026-12-21: quảng cáo không emoji ([QC] là nhãn quảng cáo bắt buộc)
    '\\[QC\\]', 'đừng bỏ lỡ', 'đặc quyền', '\\bdeal\\b', 'black friday', 'săn (?:sale|vé|thưởng)', 'dự thưởng',
    'trúng', 'giải thưởng', 'miễn (?:phí|100%)', 'bảo hiểm', 'ngoại tệ', 'quỹ nhóm', 'MoMo Nhà Mình',
    // Thông báo dịch vụ + nhắc hoá đơn: không phải giao dịch, gộp vào promo (quyết định 2026-12-21)
    'nâng cấp', 'bảo trì', 'cảnh (?:báo|giác)', 'lừa đảo', 'khuyến (?:nghị|cáo)', 'apple pay', 'xác thực', '3DS',
    'khảo sát', 'đánh giá', 'lịch (?:nghỉ|giao dịch)', 'không thành công', 'từ chối', 'kích hoạt thẻ', 'mật khẩu',
    'nhận được thông báo mới', 'đến kỳ thanh toán hóa đơn',
  ].join('|'),
  'iu',
)

// Push Apple Wallet: chỉ "<tên ngân hàng> <số tiền> ₫" (không '•': dạng "Đã từ chối • 411.568 ₫").
// Có thể trùng với tin của chính ngân hàng — chỉ là GỢI Ý transaction, không ghi tự động.
const WALLET_PUSH = /^[^\d\n][^\n•]{1,60}\s+\d{1,3}(?:\.\d{3})+ ₫\s*$/

export function classifyUnparsed(text: string): SuggestedKind {
  if (CARD_REMINDER.test(text)) return 'card_reminder'
  if (SIGNED_AMOUNT.test(text) || TX_LABELS.test(text) || WALLET_PUSH.test(text)) return 'transaction'
  if (CARD_REMINDER_WEAK.test(text)) return 'card_reminder'
  if (PROMO.test(text)) return 'promo'
  return 'unknown'
}
