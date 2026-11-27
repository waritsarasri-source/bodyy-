/* ==========================================================
   Body Scent — script.js (ใช้ร่วมกันทุกหน้า)
   - product.html : แสดงการ์ดสินค้า + กรองตาม mood
   - order.html   : เติมฟอร์มจาก URL parameter + ส่งออเดอร์
   - admin.html   : แสดงออเดอร์จาก Google Sheet (CSV)
   แต่ละส่วนจะทำงานเฉพาะเมื่อหน้านั้นมี element ที่ต้องใช้
   ========================================================== */

(function () {
  'use strict';

  const PRODUCTS_URL = 'products.json';
  const ORDER_ENDPOINT =
    'https://script.google.com/macros/s/AKfycbxBAUC2S2G8Cs_hcY_RIzKj02r9u-ER1eISRlGV4x9YbdAGfezlWuHPAQBWWHAWbTbR-Q/exec';
  const ORDERS_CSV_URL =
    'https://docs.google.com/spreadsheets/d/e/2PACX-1vSAbZWpKkRuy0Oq8N-owWmdbIgNBn0j6bk3sLw4HLdYXxixh81qgKi_4RiVagukg3NgfayG4Uis8-2x/pub?gid=0&single=true&output=csv';

  const MOODS = [
    { key: 'all', label: 'ทั้งหมด' },
    { key: 'fresh', label: 'Fresh' },
    { key: 'sweet', label: 'Sweet' },
    { key: 'confident', label: 'Confident' },
    { key: 'romance', label: 'Romance' }
  ];

  /* ---------- Helpers ---------- */

  // สร้าง element โดยใช้ textContent เสมอ (กัน HTML injection จากข้อมูลที่ลูกค้ากรอก)
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function formatPrice(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString('th-TH') : String(value);
  }

  /* ==========================================================
     1) product.html — การ์ดสินค้า + ปุ่มกรอง mood
     ========================================================== */

  function initProductPage() {
    const list = document.getElementById('product-list');
    const bar = document.getElementById('filter-bar');
    if (!list || !bar) return;

    let products = [];
    let activeMood = 'all';

    // กรองอัตโนมัติจาก ?mood=xxx
    const moodParam = (new URLSearchParams(window.location.search).get('mood') || '').toLowerCase();
    if (MOODS.some(function (m) { return m.key === moodParam; })) {
      activeMood = moodParam;
    }

    function buildCard(p) {
      const card = el('article', 'product-card');
      card.dataset.mood = p.mood;

      const media = el('div', 'product-card__media');
      const img = document.createElement('img');
      img.src = p.image;
      img.alt = p.name;
      img.loading = 'lazy';
      media.appendChild(img);

      const body = el('div', 'product-card__body');

      const moodInfo = MOODS.find(function (m) { return m.key === p.mood; });
      const moodLabel = el('span', 'mood-label');
      moodLabel.appendChild(el('span', 'mood-dot'));
      moodLabel.appendChild(document.createTextNode(moodInfo ? moodInfo.label : p.mood));

      const title = el('h3', 'product-card__title', p.name);

      const meta = el('div', 'product-card__meta');
      const sizeText = p.size || (p.type === 'rollon' ? 'โรลออน' : '');
      meta.appendChild(el('span', 'product-card__size', sizeText));
      meta.appendChild(el('span', 'price', formatPrice(p.price) + ' บาท'));

      // ชื่อสินค้าที่ส่งไปหน้า order = ชื่อ + ไซส์ (ถ้ามี)
      const itemName = p.size ? p.name + ' ' + p.size : p.name;
      const orderLink = el('a', 'btn btn--accent btn--block', 'สั่งซื้อ');
      orderLink.href =
        'order.html?item=' + encodeURIComponent(itemName) +
        '&price=' + encodeURIComponent(p.price);
      orderLink.style.marginTop = '1.5rem';

      body.appendChild(moodLabel);
      body.appendChild(title);
      body.appendChild(meta);
      body.appendChild(orderLink);

      card.appendChild(media);
      card.appendChild(body);
      return card;
    }

    function renderList() {
      list.textContent = '';
      const visible = products.filter(function (p) {
        return activeMood === 'all' || p.mood === activeMood;
      });
      if (!visible.length) {
        list.appendChild(el('p', '', 'ไม่พบสินค้าในหมวดนี้'));
        return;
      }
      visible.forEach(function (p) { list.appendChild(buildCard(p)); });
    }

    function updateChips() {
      bar.querySelectorAll('.chip').forEach(function (chip) {
        const isActive = chip.dataset.mood === activeMood;
        chip.classList.toggle('is-active', isActive);
        chip.setAttribute('aria-pressed', String(isActive));
      });
    }

    // สร้างปุ่มกรอง
    bar.textContent = '';
    MOODS.forEach(function (m) {
      const chip = el('button', 'chip', m.label);
      chip.type = 'button';
      chip.dataset.mood = m.key;
      chip.addEventListener('click', function () {
        activeMood = m.key;
        updateChips();
        renderList();
      });
      bar.appendChild(chip);
    });
    updateChips();

    list.appendChild(el('p', '', 'กำลังโหลดสินค้า...'));

    fetch(PRODUCTS_URL)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        products = data;
        renderList();
      })
      .catch(function (error) {
        console.error(error);
        list.textContent = '';
        list.appendChild(el('p', '', 'ไม่สามารถโหลดสินค้าได้ กรุณาลองใหม่อีกครั้ง'));
      });
  }

  /* ==========================================================
     2) order.html — เติมฟอร์มอัตโนมัติ + ส่งออเดอร์
     ========================================================== */

  function initOrderPage() {
    const form = document.getElementById('orderForm');
    if (!form) return;

    // อ่าน item และ price จาก URL แล้วเติมลงฟอร์มทันที
    const params = new URLSearchParams(window.location.search);
    const item = params.get('item');
    const price = params.get('price');

    const itemsField = document.getElementById('items');
    const totalField = document.getElementById('total');

    if (item && itemsField) itemsField.value = item;
    if (price && totalField) totalField.value = price;

    function fieldValue(id) {
      const field = document.getElementById(id);
      return field ? field.value.trim() : '';
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!form.reportValidity()) return;

      const payload = {
        customerName: fieldValue('customerName'),
        contact: fieldValue('contact'),
        items: fieldValue('items'),
        total: fieldValue('total'),
        note: fieldValue('note')
      };

      const submitBtn = form.querySelector('[type="submit"]');
      if (submitBtn) submitBtn.disabled = true; // กันกดซ้ำ

      fetch(ORDER_ENDPOINT, {
        method: 'POST',
        body: JSON.stringify(payload)
      })
      .then(() => { window.location.href = 'thankyou.html'; })
      .catch(error => {
        console.error(error);
        if (submitBtn) submitBtn.disabled = false;
        alert('เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง');
      });
    });
  }

  /* ==========================================================
     3) admin.html — ตารางออเดอร์จาก Google Sheet (CSV)
     ========================================================== */

  // parse CSV เอง: รองรับ "..." , "" (quote ซ้อน), คอมมาและขึ้นบรรทัดใหม่ในช่อง, CRLF
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    text = text.replace(/^\uFEFF/, '');

    for (let i = 0; i < text.length; i++) {
      const c = text[i];

      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += c;
        }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += c;
      }
    }

    if (field !== '' || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  function initAdminPage() {
    const tbody = document.querySelector('#ordersTable tbody');
    if (!tbody) return;

    const COLUMNS = 6; // วันเวลา, ชื่อลูกค้า, เบอร์โทร/Line, รายการสินค้า, จำนวนเงินรวม, หมายเหตุ

    function showMessage(message) {
      tbody.textContent = '';
      const tr = document.createElement('tr');
      const td = el('td', '', message);
      td.colSpan = COLUMNS;
      tr.appendChild(td);
      tbody.appendChild(tr);
    }

    showMessage('กำลังโหลดข้อมูล...');

    fetch(ORDERS_CSV_URL + '&_=' + Date.now())
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (text) {
        const rows = parseCSV(text);
        rows.shift(); // ตัดแถวหัวตาราง

        const orders = rows
          .filter(function (r) {
            return r.some(function (cell) { return cell.trim() !== ''; });
          })
          .reverse(); // ชีตเพิ่มแถวต่อท้าย → กลับด้านให้ล่าสุดขึ้นก่อน

        if (!orders.length) {
          showMessage('ยังไม่มีรายการสั่งซื้อ');
          return;
        }

        tbody.textContent = '';
        orders.forEach(function (r) {
          const tr = document.createElement('tr');
          for (let i = 0; i < COLUMNS; i++) {
            const value = r[i] !== undefined ? r[i] : '';
            tr.appendChild(el('td', '', i === 4 ? formatPrice(value) : value));
          }
          tbody.appendChild(tr);
        });
      })
      .catch(function (error) {
        console.error(error);
        showMessage('ไม่สามารถโหลดข้อมูลได้ กรุณาลองใหม่อีกครั้ง');
      });
  }

  /* ---------- Start ---------- */

  document.addEventListener('DOMContentLoaded', function () {
    initProductPage();
    initOrderPage();
    initAdminPage();
  });
})();
