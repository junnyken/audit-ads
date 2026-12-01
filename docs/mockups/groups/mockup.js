/* UI fixtures only. No network, storage or Python matcher emulation. */
(() => {
  const params = new URLSearchParams(location.search);
  const category = params.get('category') === 'other_joined' ? 'other_joined' : 'own_admin';
  const joined = category === 'other_joined';
  const groupName = joined ? 'Group demo của người khác đã tham gia' : 'Group demo tự quản trị';
  document.querySelectorAll('nav a[href], .button[href]').forEach(link => {
    if (!link.getAttribute('href').includes('index.html')) {
      link.search = new URLSearchParams({ category }).toString();
    }
  });
  document.querySelectorAll('[data-group]').forEach(node => { node.textContent = groupName; });
  const categorySelect = document.querySelector('#category');
  if (categorySelect) {
    categorySelect.value = category;
    document.querySelector('#group-name').textContent = groupName;
    document.querySelector('#category-note').textContent = joined
      ? 'Việc tham gia do người dùng khai báo; quyền đăng bài và nội quy hiện tại chưa được xác minh.'
      : 'Quyền quản trị Group do người dùng khai báo, chưa được nền tảng xác nhận.';
    categorySelect.addEventListener('change', () => { location.search = new URLSearchParams({ category: categorySelect.value }); });
  }
  const form = document.querySelector('#demo-check');
  if (form) {
    const fixture = document.querySelector('#fixture');
    const approval = document.querySelector('#approval');
    const draft = document.querySelector('#draft');
    const result = document.querySelector('#result');
    const texts = { block: 'Cam kết 100%. Có ưu đãi.', warn: 'Có ưu đãi.', none: 'Lịch sinh hoạt tuần này.', exception: 'Ví dụ cam kết 100%.', empty: '' };
    const resetResult = () => { result.textContent = 'Chưa kiểm tra · not_checked'; result.className = 'card'; };
    const update = () => { draft.value = texts[fixture.value]; resetResult(); };
    update();
    fixture.addEventListener('change', update);
    approval.addEventListener('change', resetResult);
    form.addEventListener('reset', () => { setTimeout(update, 0); });
    form.addEventListener('submit', event => {
      event.preventDefault();
      resetResult();
      if (approval.value !== 'yes' || fixture.value === 'empty') {
        result.textContent = 'not_checked · Thiếu rules được xác nhận hoặc bản nháp trống.';
      } else {
        const outputs = {
          block: ['violations · demo-block: 1; demo-warn: 1. Kết quả fixture, không phải kiểm tra thật.', 'block'],
          warn: ['warnings · demo-warn: 1. Kết quả fixture, không phải kiểm tra thật.', 'warn'],
          none: ['no_matches · Không khớp rules demo. Không phải xác nhận an toàn.', ''],
          exception: ['no_matches · Ngoại lệ cùng câu chỉ miễn demo-block. Không phải xác nhận an toàn.', '']
        };
        const [copy, tone] = outputs[fixture.value];
        result.textContent = copy;
        result.className = `card ${tone}`;
      }
    });
  }
  const state = document.querySelector('#state');
  if (state) {
    const states = {
      empty: ['Danh sách trống', 'Chưa có Group nào trong danh sách demo. Thêm Group thật cần luồng backend ở slice tiếp theo.', 'registry.html', 'Xem danh sách mẫu'],
      error: ['Không tải được · error', 'Chưa có dữ liệu để hiển thị. Không có thay đổi nào được lưu.', 'states.html', 'Thử lại demo'],
      denied: ['Không có quyền · denied', 'Bạn không có quyền xem dữ liệu này. Không hiển thị bản ghi Group.', '../index.html', 'Về tổng quan'],
      unknown: ['Chưa rõ · unknown', 'Chưa đủ bằng chứng về vai trò hoặc nội quy Group. Chưa kiểm tra nội dung.', 'registry.html', 'Xem nguồn khai báo mẫu'],
      no_rules: ['Chưa có rules được xác nhận · not_checked', 'Không thể kiểm tra bản nháp khi chưa có rules được xác nhận nội bộ.', 'rules.html', 'Xem rules mẫu']
    };
    state.addEventListener('change', () => {
      const [title, copy, href, label] = states[state.value];
      document.querySelector('#state-title').textContent = title;
      document.querySelector('#state-copy').textContent = copy;
      const action = document.querySelector('#state-action');
      action.href = `${href}?${new URLSearchParams({ category })}`;
      action.textContent = label;
    });
  }
})();
