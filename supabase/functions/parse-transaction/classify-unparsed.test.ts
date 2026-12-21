// classifyUnparsed với mẫu THẬT (đã đổi tên/STK). Đo trên toàn bộ 99 tin của
// unparsed_messages (21/10/2026): 31/31 giao dịch -> transaction, 3/3 nhắc thẻ,
// 62 promo, 0 giao dịch bị gắn promo. Bổ sung 2026-12-21 từ 199 tin `unknown` còn mở
// (giao dịch chưa có parser, nhắc thẻ có dấu, quảng cáo/thông báo dịch vụ/hoá đơn -> promo).
// Chạy: docker run --rm -v "$PWD/supabase/functions/parse-transaction:/app" -w /app \
//         denoland/deno:2.1.4 test --allow-all classify-unparsed.test.ts

import { assertEquals } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { classifyUnparsed, type SuggestedKind } from './classify-unparsed.ts'
import { normalizeInput } from './helpers.ts'

const SP = ' '

const samples: Array<[SuggestedKind, string]> = [
  // --- giao dịch chưa có parser (bank chưa rõ) — PHẢI hiện trong hộp tin
  ['transaction', 'Thông báo ghi có\nTài khoản **0265 thay đổi +  VND 10,000.\nSố dư khả dụng: VND 97,600.\nNguyen Van An;NGUYEN VAN AN chuyen tien'],
  ['transaction', '-10,000 VND\nTài khoản: 800xx0300\nSố dư: 0 VND\nND: 80001670300-Ref 6291MCOBQ2CIY6AY-CK 24/7 cho 0349000265-NGUYEN VAN AN chuyen tien'],
  ['transaction', '+10,000 VND\nTài khoản: 800xx0300\nSố dư: 10,000 VND\nND: 80001670300-6291YOLOP2M9ZE57-Chuyen khoan tu Cake'],
  ['transaction', 'Thông báo biến động số dư\nSố dư tài khoản của bạn vừa tăng 10.000 đ. Nội dung: NGUYEN VAN AN chuyen tien. Số dư hiện tại của tài khoản thanh toán là 10.020 đ'],
  ['transaction', 'Thông báo VPBank\nQuý khách có thông báo biến động số dư mới'],
  // --- dạng đã có parser, vẫn phải nhận là giao dịch nếu parser lỗi
  ['transaction', 'Thanh toán TRÀ TRÁI CÂY X thành công\nBạn đã thực hiện thanh toán thành công cho TRÀ TRÁI CÂY X với số tiền 15.000đ. Nhấn để kiểm tra giao dịch ngay bạn nhé.'],
  ['transaction', `Thông báo BIDV\nTài khoản thanh toán: 1440001234${SP}Số tiền GD: -546,000 VND${SP}Số dư cuối: 436,832 VND${SP}Nội dung giao dịch: SMB-TkThe :QRPACQ1ZZZZ21131974`],
  ['transaction', 'Tin biến động số dư\nThời gian: 20/10/2026 17:32\nTài khoản: 104800004982\nGiao dịch: -79,000 VND\nSố dư hiện tại: 70,758 VND\nNội dung: GD thanh toan tai Grab, the 0702'],
  ['transaction', '-48.750 đ\nTài khoản tín dụng, thẻ ••9526\nTại Grab* A-9VM6539GX97DAV 00 VN, lúc 10:11 19/10/2026'],
  ['transaction', 'SHB SAHA\nPhát sinh -10,000 VND\nTài khoản 0349000265\nNGUYEN VAN AN chuyen tien'],
  ['transaction', 'Thông báo HDBank\n18/10/2026 11:30:51 TK 0349000265(VND)\n-10,000\nSD 35\nSD KHA DUNG 35\nND NGUYEN VAN AN chuyen tien'],
  ['transaction', 'Sacombankpay: Thông báo\nNgày 20/10/2026 08:37 Cảm ơn Quý khách đã thanh toán 5,000,000 VND vào thẻ Amex Platinum Credit 3779.Số dư khả dụng: 26,381,042 VND.'],
  // --- nhắc thanh toán thẻ
  ['card_reminder', 'Thông báo HDBank\nThe 4987**5858: Tong du no: 1,219,710 VND. So tien thanh toan toi thieu 36,591 VND. QK vui long thanh toan truoc 16h30 ngay 04/11/26.'],
  ['card_reminder', 'Thông báo BIDV\nBIDV thông báo: Sao kê thẻ JCB Credit Ultimate 3565xx6385 kỳ 20/10: Dư nợ cuối kỳ 1,500,000 VND. Số tiền thanh toán tối thiểu 75,000 VND, ngày đến hạn thanh toán 04/11/2026.'],
  // --- quảng cáo, kể cả loại có số tiền / % / "điểm" / "hoàn tiền"
  ['promo', '🚨 GIỜ VÀNG GIAO DỊCH HOÀN 50% Giao dịch từ 100.000đ trên App HDBank: ✔️ Hoàn 50% tối đa 50.000đ ✔️ Tặng thêm 500.000đ cho top 10 KH'],
  ['promo', '+2.2% lãi suất khi bạn quay lại Tiếp tục kế hoạch tích lũy với mức sinh lời đến 9.6%/năm. Mở sổ ngay hôm nay!'],
  ['promo', 'Hành trình vì những bước tiến +10,000 điểm từ Chi tiêu qua Thẻ tín dụng. Đổi mảnh ghép ngay!'],
  ['promo', 'Thứ 5 vàng - Chuyển tiền quốc tế siêu dễ dàng Giảm ngay 50% phí cho giao dịch từ 250 triệu VND. Thủ tục nhanh gọn, miễn phí tư vấn!'],
  ['promo', 'SacombankPay : Ðăng ký trả góp\nThẻ Amex Platinum Credit 3779 giao dịch 5,872,362 tại cửa hàng CT TNHH HK đã đủ điều kiện trả góp. Chạm để đăng ký ngay.'],
  ['promo', 'Chi tiêu nhẹ ví, ưu đãi hết ý ✨ Chia nhỏ giao dịch lớn của bạn với trả góp ngay trên SmartBanking 🎉 Hoàn 100K cho giao dịch từ 10-20tr.'],
  ['promo', 'Thông báo HDBank Thẻ HDBank giảm đến 320.000 đồng tại Lazada!'],
  ['promo', '‼️ Cập nhật ngay ACB ONE trước 24/10/2026 Phiên bản 3.58.0 đã sẵn sàng.'],
  ['promo', 'MỘT HẠN MỨC, NHIỀU DÒNG TIỀN Rút tiền từ hạn mức thẻ tín dụng về tài khoản, lãi suất ưu đãi từ 1,25%!'],
  // ===== Bổ sung 2026-12-21 (199 tin `unknown` thật trên prod, đã đổi tên/STK/mã hoá đơn) =====
  // --- giao dịch thật trước đây rơi vào unknown — PHẢI là transaction (không bao giờ promo)
  ['transaction', 'Thong bao thay doi so du tai khoan ACB: TK 4191111(VND) + 493,000 luc 09:14 16/12/2026. So du 500,000. GD: NGUYEN VAN AN Chuyen tien'],
  ['transaction', 'Thông báo giao dịch thẻ ACB: The 4365***1111 duoc ghi co 499,629 VND tai 120181111. So du kha dung: 72,000,000 VND'],
  ['transaction', 'Thông báo giao dịch 14/12/26 10:19:52\nSố tài khoản: 8107041111111\nPhát sinh: +63,200\nSố dư: 64,028 VND\nNội dung: NGUYEN VAN AN Chuyen tien'],
  ['transaction', 'Thông báo HDBank\n18/12/2026 20:21:45 Cam on quy khach da thanh toan du no TK The 816961111111 GD: 2,643,000 VND. So du kha dung: 28,940,530 VND.'],
  ['transaction', 'Thông báo BIDV\nQuý khách đã thanh toán thành công số tiền 4,940,000 VND cho UNO 1, số hóa đơn 1680730626301111.'],
  ['transaction', 'Thẻ Visa Pla LifeStyle\nNgày 01/11/2026 15:10 Quý khách đã thanh toán thành công 499,172VND vào tài khoản thẻ 90661111'],
  ['transaction', 'Thông báo Eximbank\nThông báo thanh toán thẻ tín dụng\nThẻ VISA 1111 Đã được thanh toán 4,725 VND vào lúc 13:02:20 08/12/2026.'],
  ['transaction', 'Sacombankpay: Thông báo 10/12/26 21:01\nChuyển 301,080VND vào thẻ Visa UNIQ CR Platinum 4682 - HOAN TIEN THE UNIQ KY BILL THANG 11'],
  ['transaction', 'Thông báo BIDV\nThẻ 4271xx1111 hoàn số tiền 800,000 VND, hạn mức khả dụng tạm tính: 3,537,000 VND'],
  ['transaction', 'Thông báo HDBank 06/12/2026 09:56:11 The 1111 duoc hoan tien cho GD: 10,000.00 VND Tai: VNPAY*VIVNPAY'],
  ['transaction', 'Nhận tiền chuyển khoản vào Túi Thần Tài\nBạn đã nhận 200.000đ vào Túi Thần Tài bằng phương thức chuyển khoản từ ngân hàng.'],
  ['transaction', 'Nhận tiền chuyển khoản từ NGUYEN VAN AN\nSố tiền 10.000 ₫, kèm lời nhắn: "NGUYEN VAN AN chuyen tien".'],
  ['transaction', 'Góp quỹ thành công\nNGUYEN VAN AN đã góp 1.000.000 ₫ vào Sinh hoạt chung.'],
  ['transaction', 'Bạn vừa nhận tiền về Quỹ\nBạn vừa nhận số tiền 2.000 ₫ vào Quỹ tiền thưởng. Bấm để xem chi tiết.'],
  ['transaction', 'Giao dịch thẻ được duyệt\nGiao dịch được chấp nhận NGUYEN VAN AN(**74) 03-11-2026/19:02/6,537,000/CUA HANG X'],
  ['transaction', '[Nhận tiền] 3,000,000 VND/[Số dư] 3,000,066 VND,104****1111 tài khoản 05.11.2026 15:23:52'],
  ['transaction', 'Giao dịch chờ xử lý đã có kết quả\nGiao dịch chuyển 500.000 đ đến NGUYEN VAN AN ngày 07/12/2026 - 19:32 đã thành công.'],
  ['transaction', '+33 VND\nTài khoản: 104021111111\nSố dư: 901,151 VND\nThời gian: 19/12/2026 12:22:00'],
  // giao dịch CÓ từ khoá quảng cáo/thông báo trong nội dung: transaction phải được xét TRƯỚC promo (recall)
  ['transaction', 'Tin biến động số dư\nTài khoản: 104800001111\nGiao dịch: +200,000 VND\nNội dung: Hoàn tiền ưu đãi Black Friday'],
  ['transaction', 'Thông báo giao dịch 14/12/26 10:19:52\nSố tài khoản: 8107041111111\nPhát sinh: -1,500,000\nNội dung: Thanh toan bảo hiểm xe'],
  ['transaction', 'Thông báo BIDV\nQuý khách đã thanh toán thành công số tiền 968,231 VND cho EVN, hóa đơn đến kỳ thanh toán tháng 11. Đánh giá dịch vụ'],
  // review phase 2: tin thành công có số tiền thắng từ khoá promo; dư nợ cuối tin không cướp giao dịch
  ['transaction', 'Giao dịch Apple Pay thành công 250.000 VND tại CUA HANG X luc 21/12/2026 10:00 the ****1111'],
  ['transaction', 'Hoàn tiền 120.000đ vào thẻ ****1111 luc 10:00 21/12'],
  ['transaction', 'TK the ****1111: -500,000 VND luc 21/12/2026 10:00 tai CUA HANG X. Tong du no: 12,500,000 VND'],
  ['transaction', 'Thẻ ****1111 được ghi có 500.000 VND lúc 10:00 21/12/2026'],
  ['card_reminder', 'The ****1111: Tong du no 1,000,000 VND. Han thanh toan 20/11/2026'],
  // push Apple Wallet: chỉ tên ngân hàng + số tiền (có thể trùng tin ngân hàng — chỉ gợi ý, không ghi tự động)
  ['transaction', 'Cake by VPBank\n55.000 ₫'],
  ['transaction', 'Orient Commercial Joint Stock Bank 349.000 ₫'],
  ['transaction', 'HDBank 72.000 ₫'],
  // --- nhắc thanh toán THẺ TÍN DỤNG (có dấu, không dấu, không liền nhau)
  ['card_reminder', 'Thẻ tín dụng 1111 sắp đến hạn thanh toán\nTổng dư nợ 994,822 VND, tối thiểu 50,000 VND. Ngày đến hạn 20/11/2026.'],
  ['card_reminder', 'Thông báo HDBank\n05/11/2026 03:00. Thẻ TD 4987***1111. Tổng dư nợ sao kê 1,219,710 VND. Số tiền tối thiểu cần thanh toán 36,591 VND'],
  ['card_reminder', 'Thông báo sao kê thẻ tín dụng\nSao kê Thẻ tín dụng 520980XXXXXX1111 tháng 12/2026 của Quý khách'],
  ['card_reminder', 'Thông báo sao kê thẻ tín dụng\nDư nợ sao kê Thẻ tín dụng 356505XXXXXX1111 tháng 11/2026 của Quý khách'],
  ['card_reminder', 'Nhắc thanh toán dư nợ tối thiểu sao kê thẻ\nQuý khách vui lòng thanh toán Thẻ tín dụng 54-1111 trước 16h ngày 25/11/26'],
  ['card_reminder', 'Sao kê thẻ tín dụng\nThe TD 1111 sao ke 20/11/26. Vui long thanh toan 598,057 VND, toi thieu 100,000 VND cho TKTT 80001110000 truoc 05/12/26.'],
  ['card_reminder', 'Thông báo đảm bảo số dư trích nợ tự động\nThẻ Visa Pla LifeStyle *1111 Tài khoản 90661111 Dư nợ 499.172 VND'],
  // --- quảng cáo không emoji / từ khoá cũ
  ['promo', '[QC] Chỉ từ 25.000 đồng/tháng - Thêm một lớp bảo vệ cho những kế hoạch của bạn! Bảo Tín Song Hành BSH - Giải pháp từ SHB bảo vệ tài chính đến 3 tỷ đồng.'],
  ['promo', 'Ngày cuối Black Friday – Đừng bỏ lỡ!\nCơ hội cuối nhận ngay 300.000đ khi chi tiêu bằng thẻ tín dụng OCB dành riêng Quý khách.'],
  ['promo', 'Đặc quyền ưu tiên sở hữu sớm vé Triển lãm\nDuy nhất 15/11/2026 - Thẻ VPBank ưu tiên mua vé'],
  ['promo', 'Vẫn đang tìm nơi đổi ngoại tệ trước ngày khởi hành?\nMua ngoại tệ đúng kênh, an tâm cho mọi chuyến đi'],
  ['promo', 'Quỹ nhóm đã có trên MyVIB\nTạo quỹ ngay để mọi khoản thu chi quỹ phòng, ăn uống với đồng nghiệp được quản lý tiện lợi'],
  ['promo', 'Bảo hiểm FWD Vững ước mơ\nKhởi đầu vững chắc, trọn vẹn tương lai cùng BVBank x FWD Vững ước mơ!'],
  ['promo', 'MỪNG SINH NHẬT SHB 33 NĂM - CƠ HỘI TRÚNG IPHONE & AIRPODS VỚI 333 GIẢI THƯỞNG! Nhận ngay mã dự thưởng'],
  // --- thông báo dịch vụ: gộp vào promo (quyết định 2026-12-21)
  ['promo', 'SHB THÔNG BÁO NÂNG CẤP HỆ THỐNG!\nQuý khách vui lòng đọc kỹ thông tin để không bị gián đoạn giao dịch!'],
  ['promo', 'THÔNG BÁO LỊCH BẢO TRÌ HỆ THỐNG\nKính gửi Quý khách hàng, Eximbank không ngừng cải tiến công nghệ'],
  ['promo', 'CẢNH GIÁC TRƯỚC NHỮNG THỦ ĐOẠN LỪA ĐẢO CỦA TỘI PHẠM CÔNG NGHỆ CAO\nLPBank cảnh báo các thủ đoạn lừa đảo'],
  ['promo', 'Kết nối APPLE PAY thành công\nQuý khách đã có thể thanh toán không tiếp xúc tại cửa hàng hoặc trong ứng dụng hỗ trợ.'],
  ['promo', 'Ví “OCB Mastercard Lifestyle card” đã bị xóa khỏi Apple Pay.'],
  ['promo', 'Quý khách đã nhận được một yêu cầu xác thực giao dịch'],
  ['promo', 'Bạn có giao dịch cần xác thực\nGiao dịch tại MOMO với số tiền là 297,116₫'],
  ['promo', 'Khảo sát chất lượng dịch vụ\nQuý khách hoàn tất giao dịch trên SACOMBANK PAY, kính mời Quý khách đánh giá trải nghiệm dịch vụ, sản phẩm.'],
  ['promo', 'Thông báo giao dịch không thành công\nMB JCB: SD THE [356418....1111] [2026-10-29 17:08:36] [-1,000 VND] tai GRAB KHÔNG THÀNH CÔNG'],
  ['promo', 'Giao dịch thẻ không thành công\nThẻ Mastercard Cashback*1111 không đủ số dư khả dụng. Quý khách vui lòng nạp thêm tiền vào thẻ.'],
  ['promo', 'Cake by VPBank\nĐã từ chối • 411.568 ₫'],
  ['promo', 'THÔNG BÁO LỊCH NGHỈ NGÀY VĂN HÓA VIỆT NAM 24/11/2026\nLPBank trân trọng thông báo tới Quý Khách hàng'],
  ['promo', 'KÍCH HOẠT THẺ THÀNH CÔNG\nQUÝ KHÁCH VỪA KÍCH HOẠT THẺ THÀNH CÔNG'],
  ['promo', 'Thông báo HDBank\nQuý khách nhận được thông báo mới'],
  ['promo', 'Thiết lập mật khẩu thành công\nBạn vừa thực hiện thiết lập mật khẩu mới thành công.'],
  // --- nhắc hoá đơn điện/nước: promo, KHÔNG phải card_reminder (quyết định 2026-12-21)
  ['promo', 'Hóa đơn đã đến kỳ thanh toán\nĐã đến kỳ thanh toán hóa đơn CTĐL Cà Mau, mã hóa đơn PB11110000000, số tiền 968.231đ. Vui lòng bỏ qua nếu đã thanh toán.'],
  // --- không đoán: không có số tiền
  ['unknown', 'Thanh toán thẻ tín dụng thành công\nQuý khách đã thực hiện thanh toán thẻ tín dụng thành công'],
  // --- không rõ: hiện trong hộp (nghiêng về hiện thừa)
  ['unknown', 'Tận hưởng thêm các tiện ích tài khoản Khi duy trì số dư bình quân mỗi tháng từ 2 triệu'],
]

for (const [want, text] of samples) {
  Deno.test(`classify ${want}: ${text.slice(0, 50)}`, () => {
    assertEquals(classifyUnparsed(normalizeInput(text)), want)
    // iOS gửi NFD — sau normalizeInput kết quả phải y hệt
    assertEquals(classifyUnparsed(normalizeInput(text.normalize('NFD'))), want)
  })
}
