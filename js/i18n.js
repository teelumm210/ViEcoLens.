// ViEcoLens - Đa ngôn ngữ (nhẹ, không thư viện).
// - Ngôn ngữ mặc định: Tiếng Việt (vi). Có thể chọn English (en), lựa chọn được nhớ trong localStorage ('eco_lang').
// - Cách hoạt động: mã nguồn cũ giữ nguyên tiếng Việt; khi chọn ngôn ngữ khác, module này dịch văn bản hiển thị
//   (nội dung chữ, placeholder, title, aria-label, alt) theo từ điển và tự dịch cả nội dung được tạo động sau đó.
// - Thêm ngôn ngữ mới: thêm một mục vào LANGS và một bảng vào DICT (chuỗi nào chưa có bản dịch sẽ giữ nguyên tiếng Việt).
(() => {
    'use strict';

    const STORAGE_KEY = 'eco_lang';
    const DEFAULT_LANG = 'vi';

    const LANGS = [
        { code: 'vi', name: 'Tiếng Việt', short: 'VI', ai: 'Tiếng Việt' },
        { code: 'en', name: 'English', short: 'EN', ai: 'English' }
    ];

    // ---------- Từ điển Việt -> Anh (khóa là chuỗi tiếng Việt đã gộp khoảng trắng) ----------
    const EN = {
        // Trang bìa & tài khoản
        'ViEcoLens - Trợ lý Môi trường AI': 'ViEcoLens - AI Environmental Assistant',
        'Trợ lý Môi trường AI': 'AI Environmental Assistant',
        'Quét & phân loại rác': 'Scan & sort waste',
        'Gợi ý tái chế sáng tạo': 'Creative recycling ideas',
        'Chat với Greeny AI': 'Chat with Greeny AI',
        'Bắt đầu': 'Get started',
        'Đổi tài khoản': 'Switch account',
        'Đăng nhập': 'Log in',
        'Tạo tài khoản': 'Create account',
        'Tên đăng nhập': 'Username',
        'Mã khôi phục': 'Recovery code',
        'Tên hiển thị': 'Display name',
        'vd: Lâm': 'e.g. Lam',
        'Mật khẩu': 'Password',
        'Ít nhất 6 ký tự': 'At least 6 characters',
        'Nhập lại mật khẩu': 'Re-enter password',
        'Tài khoản mới bắt đầu với 0 điểm.': 'New accounts start with 0 points.',
        'Dùng thử không cần tài khoản': 'Try without an account',
        '← Quay lại': '← Back',
        'Quên mật khẩu?': 'Forgot password?',
        'Lưu mã khôi phục của bạn': 'Save your recovery code',
        'Mã này giúp bạn đặt lại mật khẩu nếu quên. Mã chỉ hiện một lần, hãy chụp màn hình hoặc ghi lại ở nơi an toàn.': 'This code lets you reset your password if you forget it. It is shown only once, so take a screenshot or write it down somewhere safe.',
        'Sao chép mã': 'Copy code',
        'Tôi đã lưu mã, tiếp tục': 'I saved the code, continue',
        'Đặt lại mật khẩu': 'Reset password',
        'Mật khẩu mới': 'New password',
        'Đăng xuất': 'Log out',
        'Đang mở form đăng nhập...': 'Opening login form...',
        'Có lỗi xảy ra, vui lòng thử lại.': 'Something went wrong, please try again.',
        'Đã sao chép mã khôi phục.': 'Recovery code copied.',
        'Không sao chép được, hãy ghi lại mã này.': 'Could not copy, please write this code down.',
        'Đăng xuất khỏi tài khoản này?': 'Log out of this account?',
        'Tên đăng nhập gồm 3–20 ký tự: chữ không dấu, số, dấu _ hoặc dấu chấm.': 'Username must be 3–20 characters: letters without accents, digits, _ or a dot.',
        'Mật khẩu cần ít nhất 6 ký tự.': 'Password needs at least 6 characters.',
        'Mật khẩu nhập lại không khớp.': 'Passwords do not match.',
        'Tên đăng nhập đã tồn tại, hãy chọn tên khác.': 'That username already exists, please choose another.',
        'Sai tên đăng nhập hoặc mật khẩu.': 'Wrong username or password.',
        'Không lưu được tài khoản (bộ nhớ trình duyệt đầy hoặc đang ở chế độ ẩn danh).': 'Could not save the account (browser storage is full or you are in private mode).',
        'Hãy nhập mã khôi phục.': 'Please enter the recovery code.',
        'Cần có mạng để đặt lại mật khẩu. Hãy thử lại sau.': 'You need an internet connection to reset your password. Please try again later.',
        'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.': 'Your session has expired. Please log in again.',
        'Bạn đã đạt giới hạn điểm của hôm nay.': 'You have reached today\'s points limit.',
        'Không cộng được điểm lần này.': 'Could not add points this time.',
        'Chưa đăng nhập — dữ liệu không được lưu': 'Not logged in — data is not saved',

        // Điều hướng & màn hình chính
        'Vì tương lai xanh': 'For a green future',
        'Học & Chơi': 'Learn & Play',
        'Trang cá nhân': 'Profile',
        'Xếp hạng': 'Leaderboard',
        '1,250 Điểm': '1,250 Points',
        'Ảnh đã chụp': 'Captured photo',
        'Greeny Live: nhận diện nhiều vật + trò chuyện giọng nói': 'Greeny Live: detect many objects + voice chat',
        'Bản đồ Xanh': 'Green Map',
        'Điểm': 'Points',
        'Đặt vật vào đây': 'Place the object here',
        'Đang khởi động camera...': 'Starting camera...',
        'Tải ảnh lên': 'Upload photo',
        'Quét lại': 'Scan again',
        'Đổi camera': 'Switch camera',
        'RÁC TÁI CHẾ': 'RECYCLABLE WASTE',
        'RÁC HỮU CƠ': 'ORGANIC WASTE',
        'RÁC NGUY HIỂM': 'HAZARDOUS WASTE',
        'RÁC VÔ CƠ': 'GENERAL WASTE',
        'KHÔNG RÕ': 'UNKNOWN',
        'Chai nhựa': 'Plastic bottle',
        'Mức thân thiện môi trường của nhóm rác này (không phải độ chắc chắn của AI)': 'Eco-friendliness of this waste group (not the AI\'s certainty)',
        'Mức thân thiện môi trường': 'Eco-friendliness level',
        'VẬT THỂ TRONG ẢNH (': 'OBJECTS IN THE PHOTO (',
        ') · chạm để xem chi tiết': ') · tap for details',
        'MỨC THÂN THIỆN MÔI TRƯỜNG': 'ECO-FRIENDLINESS LEVEL',
        'Phân hủy siêu chậm. Tạo vi nhựa gây hại cho đất.': 'Decomposes extremely slowly. Creates microplastics that harm the soil.',
        'GIẢI PHÁP TỪ AI': 'AI SOLUTION',
        'Nhựa tái chế được. Hãy làm sạch, tháo nhãn, đè bẹp.': 'Recyclable plastic. Clean it, remove the label and flatten it.',
        'Tra cứu cách xử lý theo quy định': 'Look up the official disposal rules',
        'HÌNH ẢNH NHẬN DIỆN': 'DETECTION IMAGE',
        'Ảnh đã quét': 'Scanned photo',
        'Hỏi Greeny': 'Ask Greeny',
        'Đọc to': 'Read aloud',
        'Sáng tạo': 'Creative',
        'Quét tiếp': 'Scan next',
        'Ý tưởng tái chế sáng tạo': 'Creative recycling ideas',
        'Chào bạn! 👋 Mình là': 'Hi there! 👋 I\'m',
        '— trợ lý môi trường AI của ViEcoLens. Tôi có thể giúp bạn tìm hiểu cách phân loại và xử lý rác đúng cách. Mình có thể giúp gì cho bạn?': '— the AI environmental assistant of ViEcoLens. I can help you learn how to sort and dispose of waste properly. How can I help you?',
        'Nhắn tin cho Greeny...': 'Message Greeny...',
        'Nói để nhập tin nhắn': 'Speak to type a message',
        'Hồ sơ': 'Profile',
        'Điểm danh mỗi ngày để nhận Eco Points': 'Check in every day to earn Eco Points',
        'Chưa điểm danh hôm nay': 'Not checked in today',
        'Hạng': 'Rank',
        'Chiến Thần Xanh': 'Green Champion',
        'Điểm Eco': 'Eco Points',
        'Thống kê loại rác': 'Waste statistics',
        'Tỷ lệ phân loại': 'Sorting ratio',
        'Số lượng theo nhóm': 'Count by group',
        'Lịch sử quét': 'Scan history',
        'Chưa có lịch sử quét. Hãy thử quét rác đầu tiên!': 'No scan history yet. Try scanning your first item!',
        'Xếp Hạng': 'Leaderboard',
        'Hạng của bạn:': 'Your rank:',
        'Kiến thức xu hướng và Eco Social (thử nghiệm)': 'Trends knowledge and Eco Social (beta)',
        'Quay lại': 'Back',
        'Đang khởi động…': 'Starting…',
        'Kiểm chứng bằng internet': 'Verify with the internet',
        'Đóng': 'Close',
        'Hỏi Greeny về vật này': 'Ask Greeny about this item',
        'Chạm micro để trò chuyện rảnh tay với Greeny về những vật camera đang thấy.': 'Tap the microphone to chat hands-free with Greeny about what the camera sees.',
        'Kiểm chứng': 'Verify',
        'Greeny đang xem khung hình khi bạn hỏi (chạm để tắt)': 'Greeny looks at the frame when you ask (tap to turn off)',
        'Trò chuyện': 'Chat',
        'Đọc to câu trả lời (chạm để tắt)': 'Read answers aloud (tap to turn off)',
        'Hoặc gõ câu hỏi về vật đang thấy…': 'Or type a question about what you see…',
        'Gửi': 'Send',

        // Cài đặt
        'Cài Đặt': 'Settings',
        'Ngôn ngữ': 'Language',
        'Chọn ngôn ngữ hiển thị của web': 'Choose the display language of the web app',
        'Tài khoản': 'Account',
        'Sử dụng khóa API của riêng bạn để có trải nghiệm tốt nhất và không bị giới hạn.': 'Use your own API key for the best experience with no limits.',
        'Lưu ý:': 'Note:',
        'Để trống và bấm lưu để dùng Key miễn phí của hệ thống.': 'Leave it empty and press save to use the free system key.',
        'Nhập API Key hoặc để trống...': 'Enter API Key or leave empty...',
        'Lưu hoặc Reset': 'Save or Reset',
        'Mô hình AI': 'AI model',
        'KHUYÊN DÙNG': 'RECOMMENDED',
        'YOLO nhận diện vật thể siêu nhanh trên trình duyệt → Gemini phân loại rác chi tiết. Bounding box chính xác, tốn ít token API.': 'YOLO detects objects super fast in the browser → Gemini classifies the waste in detail. Accurate bounding boxes, low API token use.',
        'YOLO đang tải...': 'YOLO is loading...',
        'Chậm hơn (~2s) nhưng thông minh, nhận diện vạn vật và có thể suy luận logic.': 'Slower (~2s) but smart: recognizes almost anything and can reason logically.',
        'Cực nhanh (': 'Very fast (',
        '0.5s), phân tích Offline nhưng bắt buộc bạn phải huấn luyện (Train) cho nó nhận diện rác.': '0.5s), works offline but you must train it to recognize waste.',
        'Tải Model Về': 'Download model',
        'Tải Model Lên': 'Upload model',
        'Giọng nói': 'Voice',
        'Tự động đọc kết quả/trả lời': 'Auto-read results/answers',
        'Đọc kết quả quét và câu trả lời của Greeny': 'Read scan results and Greeny\'s answers aloud',
        'Nói xong tự gửi': 'Auto-send after speaking',
        'Tự gửi tin nhắn khi bạn ngừng nói': 'Send the message automatically when you stop talking',
        'Tốc độ đọc': 'Reading speed',
        'Nguồn giọng đọc': 'Voice source',
        'Tự động: dùng giọng tiếng Việt của thiết bị, nếu không có thì dùng giọng AI': 'Auto: use the device\'s Vietnamese voice, otherwise use the AI voice',
        'Tự động': 'Auto',
        'Giọng thiết bị': 'Device voice',
        'Giọng AI Gemini (rõ nhất)': 'Gemini AI voice (clearest)',
        'Giọng AI': 'AI voice',
        'Kore (chắc, rõ)': 'Kore (firm, clear)',
        'Sulafat (ấm)': 'Sulafat (warm)',
        'Achird (thân thiện)': 'Achird (friendly)',
        'Leda (trẻ trung)': 'Leda (youthful)',
        'Charon (thông tin)': 'Charon (informative)',
        'Cách cài giọng tiếng Việt cho thiết bị': 'How to install a Vietnamese voice on your device',
        'Cài đặt › Thời gian & ngôn ngữ › Giọng nói › Thêm giọng › Tiếng Việt. Trình duyệt Edge có sẵn giọng "Online (Natural)" rất rõ.': 'Settings › Time & language › Speech › Add voices › Vietnamese. The Edge browser has a very clear "Online (Natural)" voice built in.',
        'Cài đặt › Quản lý chung › Chuyển văn bản thành giọng nói › Google › Cài đặt dữ liệu giọng nói › Tiếng Việt.': 'Settings › General management › Text-to-speech › Google › Voice data settings › Vietnamese.',
        'Cài đặt › Trợ năng › Nội dung được đọc › Giọng nói › Tiếng Việt, tải giọng về.': 'Settings › Accessibility › Spoken content › Voices › Vietnamese, then download the voice.',
        'Cài đặt hệ thống › Trợ năng › Nội dung được đọc › Giọng hệ thống › Quản lý giọng nói › Tiếng Việt.': 'System Settings › Accessibility › Spoken content › System voice › Manage voices › Vietnamese.',
        'Nghe thử': 'Preview',
        'Giới Thiệu': 'About',
        'ViEcoLens là một nền tảng web ứng dụng trí tuệ nhân tạo nhằm hỗ trợ người dùng nhận diện và phân loại rác nhanh chóng, chính xác. Người dùng chỉ cần chụp hoặc tải lên hình ảnh, hệ thống sẽ sử dụng AI (Google Gemini) để phân tích và xác định loại rác như nhựa, giấy, kim loại hoặc hữu cơ. Dựa trên kết quả đó, ViEcoLens cung cấp hướng dẫn xử lý phù hợp như tái chế hoặc phân loại đúng thùng rác. Hệ thống còn đánh giá độ tin cậy và cảnh báo với các loại rác đặc biệt. Với giao diện đơn giản, dễ sử dụng, ViEcoLens hướng đến việc nâng cao ý thức bảo vệ môi trường và đưa AI vào ứng dụng thực tế, góp phần xây dựng lối sống xanh và bền vững.': 'ViEcoLens is a web platform that uses artificial intelligence to help people identify and sort waste quickly and accurately. Users simply take or upload a photo, and the system uses AI (Google Gemini) to analyze it and identify the type of waste such as plastic, paper, metal or organic. Based on the result, ViEcoLens gives suitable handling guidance such as recycling or putting it in the right bin. The system also evaluates reliability and warns about special types of waste. With a simple, easy-to-use interface, ViEcoLens aims to raise environmental awareness and bring AI into real life, contributing to a green and sustainable lifestyle.',

        // Huấn luyện cục bộ
        'Trạm Huấn Luyện AI': 'AI Training Station',
        'Đang chuẩn bị Camera...': 'Preparing camera...',
        'Đang tìm...': 'Searching...',
        'Quản lý Nhãn rác': 'Manage waste labels',
        'Tên rác (VD: Vỏ lon)': 'Waste name (e.g. Can)',
        '♻️ Tái chế': '♻️ Recyclable',
        '🍏 Hữu cơ': '🍏 Organic',
        '🗑️ Vô cơ': '🗑️ General',
        '☢️ Độc hại': '☢️ Hazardous',
        'Chưa có dữ liệu thu thập.': 'No collected data yet.',
        'Hãy thêm nhãn rác để bắt đầu huấn luyện.': 'Add a waste label to start training.',
        'Xoá toàn bộ': 'Delete all',
        'Dữ liệu tự động lưu Offline. Dữ liệu này chỉ khả dụng trên thiết bị hiện tại.': 'Data is saved offline automatically and is only available on this device.',
        'Quét': 'Scan',
        'Học': 'Learn',
        'Tải ảnh mẫu': 'Upload sample photo',
        'Xoá Lớp Rác này': 'Delete this waste class',
        'Nhấn & Giữ để Học': 'Press & hold to learn',
        'Tên nhãn này đã tồn tại rồi!': 'This label already exists!',
        'Bạn có chắc chắn muốn xóa toàn bộ dữ liệu huấn luyện cục bộ?': 'Are you sure you want to delete all local training data?',
        'Chưa nạp module Local Trainer.': 'The Local Trainer module is not loaded.',
        'Lỗi Camera': 'Camera error',

        // Trạng thái phân tích
        'Đang quét hình ảnh...': 'Scanning the image...',
        'Đang phân tích chi tiết...': 'Analyzing in detail...',
        'Đang phân loại rác thải...': 'Sorting the waste...',
        'Đang nhận diện các vật thể trong ảnh...': 'Detecting the objects in the photo...',
        'Đang kiểm tra lại bằng ảnh và internet...': 'Re-checking with the photo and the internet...',
        'Đang tra cứu internet...': 'Searching the internet...',
        'Tra cứu...': 'Looking up...',
        'Greeny đang soạn...': 'Greeny is typing...',
        'Vật thể không xác định': 'Unidentified object',
        'Không xác định': 'Unknown',
        'Không thể phân tích': 'Unable to analyze',
        'LỖI HỆ THỐNG': 'SYSTEM ERROR',
        'Lỗi kết nối': 'Connection error',
        'Lỗi chi tiết: ': 'Details: ',
        'Không có mô tả chi tiết về tác động môi trường.': 'No detailed description of the environmental impact.',
        'Hãy phân loại và bỏ rác đúng nơi quy định để bảo vệ môi trường.': 'Please sort your waste and dispose of it in the right place to protect the environment.',
        'Đã lưu API Key của bạn!': 'Your API Key has been saved!',
        'Đã xóa API Key cá nhân. Thay vào đó sẽ dùng Key mặc định của hệ thống.': 'Your personal API Key was removed. The default system key will be used instead.',
        'Hiện chưa kiểm tra lại được. Bạn thử lại sau nhé.': 'Could not re-check right now. Please try again later.',
        'Xin lỗi, kết nối thất bại. Hãy kiểm tra API Key và thử lại sau nhé.': 'Sorry, the connection failed. Please check your API Key and try again.',
        'Dịch vụ AI đang quá tải.': 'The AI service is overloaded.',
        'Máy chủ phản hồi quá lâu.': 'The server took too long to respond.',
        'Gemini phản hồi quá lâu.': 'Gemini took too long to respond.',
        'Chưa cấu hình API key trên máy chủ. Hãy nhập API Key cá nhân trong Setting.': 'No API key is configured on the server. Please enter your personal API Key in Settings.',
        'Mình chưa tìm thấy nguồn xác nhận cho nội dung này.': 'I could not find a confirming source for this.',
        'Phiên bản hiện tại không hỗ trợ tra cứu.': 'This version does not support lookups.',
        'Cách xử lý theo quy định': 'Disposal rules',
        'Cách phân biệt': 'How to tell them apart',
        'Ý tưởng thú vị': 'Fun idea',
        'Trung bình': 'Average',
        'Bước 1': 'Step 1',
        'Bước 2': 'Step 2',
        'CÓ THỂ LÀ': 'MAY BE',
        'Có thể là': 'May be',
        'Có thể là:': 'May be:',
        'bên trái': 'on the left',
        'bên phải': 'on the right',
        'ở giữa': 'in the middle',
        'AI Cục Bộ chưa có dữ liệu hoặc độ tự tin quá thấp. Hãy vào Phòng Huấn Luyện AI để học thêm.': 'The local AI has no data yet or confidence is too low. Go to the AI Training Room to teach it more.',

        // Độ tin cậy
        'Rất chắc chắn': 'Very confident',
        'Khá chắc chắn': 'Fairly confident',
        'Nên kiểm tra lại': 'Worth double-checking',
        'Chưa chắc chắn': 'Not sure',
        'Chưa chắc': 'Not sure',
        'chắc': 'sure',
        'kiểm tra': 'check',
        'Nguồn chính thống': 'Official sources',
        'Nguồn chính thống (cơ quan nhà nước / tổ chức quốc tế)': 'Official sources (government agencies / international organizations)',
        'Chụp lại góc khác': 'Retake from another angle',
        'Tra cứu cách phân biệt': 'Look up how to tell them apart',
        'Gợi ý tìm kiếm của Google': 'Google search suggestions',
        'Đã đối chiếu internet': 'Cross-checked with the internet',
        'Kiến thức chung của AI – chưa đối chiếu nguồn': 'General AI knowledge – sources not cross-checked',
        'Hiện chưa tra cứu được.': 'Cannot look this up right now.',
        'Greeny kiểm tra thông tin như thế nào?': 'How does Greeny check information?',
        'Máy dò và AI đang cho hai nhóm rác khác nhau.': 'The detector and the AI suggest two different waste groups.',
        'Máy dò và AI nhận ra chất liệu khác nhau.': 'The detector and the AI recognize different materials.',
        'Máy dò phân vân giữa hai chất liệu gần giống nhau.': 'The detector is torn between two similar materials.',
        'AI chưa chắc chắn về vật này.': 'The AI is not certain about this item.',

        // Hạng, trạng thái, điểm danh
        'Tân Binh Xanh': 'Green Rookie',
        'Người Bảo Vệ': 'Guardian',
        'Siêu Anh Hùng': 'Superhero',
        'Huyền Thoại Eco': 'Eco Legend',
        'Vừa xong': 'Just now',
        'Tái chế': 'Recyclable',
        'Hữu cơ': 'Organic',
        'Nguy hiểm': 'Hazardous',
        'Vô cơ': 'General',
        'Số lượng thu thập': 'Items collected',
        'Chưa có dữ liệu': 'No data yet',
        'Chưa gieo hạt': 'No seed planted',
        'Hạt giống đã gieo': 'Seed planted',
        'Nảy mầm': 'Sprouting',
        'Cây non': 'Sapling',
        'Cây ra hoa': 'Blooming',
        'Cây ra quả': 'Fruiting',
        'Chưa có': 'None yet',
        'Bắt đầu chuỗi ngày của bạn': 'Start your streak',
        'Không kết nối được máy chủ. Hãy thử lại.': 'Could not connect to the server. Please try again.',
        'Không thực hiện được.': 'Could not complete the action.',
        'Hôm nay bạn đã điểm danh rồi. Mai quay lại nhé!': 'You already checked in today. Come back tomorrow!',
        '🌰 Đã gieo hạt giống. Hãy tưới cây mỗi ngày nhé!': '🌰 Seed planted. Water it every day!',
        '🌸 Cây đã ra hoa!': '🌸 Your plant is blooming!',
        '🍎 Cây đã ra quả, hãy thu hoạch!': '🍎 Your plant has fruit, time to harvest!',
        '✨ Đã đeo khung mới': '✨ New frame equipped',
        'Đã gỡ khung': 'Frame removed',
        'ngày liên tiếp': 'days in a row',
        'Kỷ lục': 'Best streak',
        'Điểm danh gần nhất': 'Last check-in',
        'Tổng ngày điểm danh': 'Total check-in days',
        'Hôm nay bạn đã điểm danh': 'You checked in today',
        'Eco Points dùng được': 'Usable Eco Points',
        'Nhiệm vụ xanh hôm nay': 'Today\'s green mission',
        'Đã hoàn thành hôm nay': 'Completed today',
        'Nhiệm vụ dựa trên sự trung thực của bạn, mỗi ngày nhận điểm một lần.': 'Missions are based on your honesty; points can be earned once per day.',
        'Hạt giống': 'Seeds',
        'Bình nước': 'Water',
        'Gieo hạt giống': 'Plant a seed',
        'Chưa có hạt giống': 'No seeds yet',
        'Hôm nay đã tưới, mai quay lại nhé': 'Watered today, come back tomorrow',
        'Hết nước, điểm danh để nhận thêm': 'Out of water, check in to get more',
        'Tưới cây': 'Water the plant',
        'Khung hồ sơ': 'Profile frames',
        'Huy hiệu': 'Badges',
        'Vật trang trí cho vườn': 'Garden decorations',
        'Đang đeo (gỡ)': 'Equipped (remove)',
        'Đã sở hữu': 'Owned',
        'Đăng nhập / Đăng ký': 'Log in / Sign up',
        'Chưa kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.': 'Could not reach the server. Check your connection and try again.',
        'Đang tải...': 'Loading...',
        'Điểm danh': 'Check in',

        // Bản đồ, bộ nhận diện, giọng nói
        'Vị trí của bạn': 'Your location',
        'Bãi rác tự phát': 'Illegal dump',
        'Vừa dọn dẹp': 'Just cleaned up',
        'Cần dọn dẹp': 'Needs cleaning',
        'Tuyệt vời! Cảm ơn hành động dọn dẹp bảo vệ môi trường của bạn.': 'Great! Thank you for cleaning up to protect the environment.',
        'Ghi nhận bản đồ thành công!': 'Map entry recorded!',
        'Vật thể': 'Object',
        'Hệ thống đang tải...': 'System loading...',
        'Hệ thống sẵn sàng': 'System ready',
        'Lỗi hệ thống': 'System error',
        'Trình duyệt chưa hỗ trợ nhận dạng giọng nói. Hãy dùng Chrome hoặc Edge.': 'Your browser does not support speech recognition. Please use Chrome or Edge.',
        'Bạn chưa cấp quyền micro cho trang này.': 'You have not allowed microphone access for this page.',
        'Không nghe thấy gì, hãy thử lại nhé.': 'Could not hear anything, please try again.',
        'Lỗi mạng khi nhận dạng giọng nói.': 'Network error during speech recognition.',
        'Đã lưu Model Cục Bộ vào Máy.': 'Local model saved to this device.',
        'Chưa có mô hình để tải về!': 'There is no model to download yet!',
        'Tải mô hình thành công! Hãy vào Phòng Huấn Luyện để kiểm tra.': 'Model loaded! Go to the Training Room to try it.',

        // Tên vật thể (YOLO)
        'Bìa carton': 'Cardboard', 'Rác điện tử': 'E-waste', 'Thủy tinh': 'Glass', 'Rác y tế': 'Medical waste',
        'Kim loại': 'Metal', 'Giấy': 'Paper', 'Nhựa': 'Plastic', 'Chai/Lọ': 'Bottle/Jar',
        'Ly thủy tinh': 'Glass cup', 'Cốc/Ly': 'Cup', 'Nĩa': 'Fork', 'Dao': 'Knife', 'Muỗng/Thìa': 'Spoon',
        'Tô/Bát': 'Bowl', 'Quả chuối': 'Banana', 'Quả táo': 'Apple', 'Bánh sandwich': 'Sandwich', 'Quả cam': 'Orange',
        'Bông cải xanh': 'Broccoli', 'Cà rốt': 'Carrot', 'Xúc xích': 'Hot dog', 'Bánh donut': 'Donut', 'Bánh ngọt': 'Cake',
        'Ghế': 'Chair', 'Sofa': 'Sofa', 'Cây chậu': 'Potted plant', 'Giường': 'Bed', 'Bàn ăn': 'Dining table',
        'Bồn cầu': 'Toilet', 'Tivi': 'TV', 'Chuột máy tính': 'Computer mouse', 'Điều khiển': 'Remote control',
        'Bàn phím': 'Keyboard', 'Điện thoại': 'Phone', 'Lò vi sóng': 'Microwave', 'Lò nướng': 'Oven',
        'Máy nướng bánh': 'Toaster', 'Bồn rửa': 'Sink', 'Tủ lạnh': 'Refrigerator', 'Sách': 'Book', 'Đồng hồ': 'Clock',
        'Bình hoa': 'Vase', 'Kéo': 'Scissors', 'Gấu bông': 'Teddy bear', 'Máy sấy tóc': 'Hair dryer',
        'Bàn chải đánh răng': 'Toothbrush', 'Ba lô': 'Backpack', 'Ô/Dù': 'Umbrella', 'Túi xách': 'Handbag',
        'Cà vạt': 'Tie', 'Vali': 'Suitcase', 'Bóng thể thao': 'Sports ball', 'Người': 'Person'
    };

    const DICT = { en: EN };

    // Một số câu có phần thay đổi (số, tên...) -> quy tắc mẫu
    const RULES = {
        en: [
            [/^Xin chào, (.+)$/, 'Hello, $1'],
            [/^(\d+) Điểm$/, '$1 Points'],
            [/^(\d+) điểm$/, '$1 points'],
            [/^(\d+) ngày$/, '$1 days'],
            [/^Đã kiểm tra lại: (.+)$/, 'Re-checked: $1']
        ]
    };

    function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }

    let lang = DEFAULT_LANG;
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved && LANGS.some((l) => l.code === saved)) lang = saved;
    } catch (e) { /* bỏ qua: dùng mặc định */ }

    function lookup(viKey) {
        if (lang === DEFAULT_LANG) return null;
        const d = DICT[lang];
        if (d && Object.prototype.hasOwnProperty.call(d, viKey)) return d[viKey];
        const rules = RULES[lang] || [];
        for (const [re, rep] of rules) {
            if (re.test(viKey)) return viKey.replace(re, rep);
        }
        return null;
    }

    // Dịch một chuỗi (dùng cho mã JS muốn tự dịch)
    function t(viText) {
        const key = norm(viText);
        const out = lookup(key);
        return out == null ? viText : out;
    }

    // ---------- Dịch DOM ----------
    const textRec = new WeakMap();   // text node -> { vi, applied }
    const attrRec = new WeakMap();   // element -> { attr: { vi, applied } }
    const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);

    function applyText(node) {
        const parent = node.parentNode;
        if (!parent || SKIP_TAGS.has(parent.nodeName)) return;
        if (parent.closest && parent.closest('[data-i18n-skip]')) return;
        const rec = textRec.get(node);
        const cur = node.nodeValue;
        const vi = rec && cur === rec.applied ? rec.vi : cur;     // nội dung bị mã khác ghi đè -> coi là bản gốc mới
        const key = norm(vi);
        const out = key ? lookup(key) : null;
        if (out != null) {
            const lead = vi.match(/^\s*/)[0];
            const trail = vi.match(/\s*$/)[0];
            const val = lead + out + trail;
            textRec.set(node, { vi, applied: val });
            if (node.nodeValue !== val) node.nodeValue = val;
        } else {
            if (rec && cur === rec.applied && cur !== vi) node.nodeValue = vi;
            textRec.delete(node);
        }
    }

    function applyAttrs(el) {
        if (!el.getAttribute || (el.closest && el.closest('[data-i18n-skip]'))) return;
        let recs = attrRec.get(el);
        for (const a of ATTRS) {
            if (!el.hasAttribute(a)) continue;
            const cur = el.getAttribute(a);
            const rec = recs && recs[a];
            const vi = rec && cur === rec.applied ? rec.vi : cur;
            const out = lookup(norm(vi));
            if (out != null) {
                if (!recs) { recs = {}; attrRec.set(el, recs); }
                recs[a] = { vi, applied: out };
                if (cur !== out) el.setAttribute(a, out);
            } else if (rec) {
                if (cur === rec.applied && cur !== vi) el.setAttribute(a, vi);
                delete recs[a];
            }
        }
    }

    function walk(root) {
        if (!root) return;
        if (root.nodeType === 3) { applyText(root); return; }
        if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
        if (root.nodeType === 1) applyAttrs(root);
        const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        let n = tw.nextNode();
        while (n) {
            if (n.nodeType === 3) applyText(n); else applyAttrs(n);
            n = tw.nextNode();
        }
    }

    let observer = null;
    function startObserver() {
        if (observer || !document.documentElement) return;
        observer = new MutationObserver((muts) => {
            if (lang === DEFAULT_LANG) return;
            for (const m of muts) {
                if (m.type === 'childList') m.addedNodes.forEach((n) => walk(n));
                else if (m.type === 'characterData') applyText(m.target);
                else if (m.type === 'attributes') applyAttrs(m.target);
            }
        });
        observer.observe(document.documentElement, {
            childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ATTRS
        });
    }

    // ---------- Nút chọn ngôn ngữ ----------
    function renderSwitchers() {
        document.querySelectorAll('[data-lang-switch]').forEach((box) => {
            if (!box.dataset.built) {
                box.dataset.built = '1';
                box.setAttribute('data-i18n-skip', '');
                LANGS.forEach((l) => {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'lang-btn';
                    b.dataset.lang = l.code;
                    b.textContent = box.dataset.langSwitch === 'compact' ? l.short : l.name;
                    b.setAttribute('aria-label', l.name);
                    b.addEventListener('click', () => setLang(l.code));
                    box.appendChild(b);
                });
            }
            box.querySelectorAll('.lang-btn').forEach((b) => {
                const on = b.dataset.lang === lang;
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
        });
    }

    function setLang(code) {
        if (!LANGS.some((l) => l.code === code)) return;
        lang = code;
        try { localStorage.setItem(STORAGE_KEY, code); } catch (e) { /* bỏ qua */ }
        document.documentElement.lang = code;
        walk(document);
        renderSwitchers();
        try { window.dispatchEvent(new CustomEvent('ecolangchange', { detail: { lang: code } })); } catch (e) { /* bỏ qua */ }
    }

    // Câu dặn thêm cho Gemini để trả lời đúng ngôn ngữ đã chọn (tiếng Việt = không thêm gì, giữ nguyên hành vi cũ)
    function aiInstruction() {
        if (lang === DEFAULT_LANG) return '';
        const l = LANGS.find((x) => x.code === lang);
        return `\n\nLANGUAGE: The user's interface language is ${l.ai}. Write every free-text value you return ` +
            `(names, descriptions, suggestions, ideas, chat replies, explanations) in ${l.ai}. ` +
            `Keep JSON keys and the fixed category labels (e.g. "RÁC TÁI CHẾ", "RÁC HỮU CƠ", "RÁC NGUY HIỂM", "RÁC VÔ CƠ") exactly as instructed, untranslated.`;
    }

    window.ecoI18n = {
        get lang() { return lang; },
        languages: LANGS,
        t,
        setLang,
        aiInstruction
    };

    function init() {
        document.documentElement.lang = lang;
        renderSwitchers();
        if (lang !== DEFAULT_LANG) walk(document);
        startObserver();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
