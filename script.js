// ========== 顶部导航：窄屏折叠菜单（同模板） ==========
(function () {
    var menu = document.querySelector('.menu-toggle');
    var nav = document.querySelector('.topnav');
    var links = document.getElementById('myLinks');
    if (!menu || !nav) return;
    menu.addEventListener('click', function () {
        var open = nav.classList.toggle('responsive');
        menu.setAttribute('aria-expanded', String(open));
    });
    if (links) {
        links.querySelectorAll('a').forEach(function (a) {
            a.addEventListener('click', function () {
                nav.classList.remove('responsive');
                menu.setAttribute('aria-expanded', 'false');
            });
        });
    }
})();

// ========== 拾穗：展开 / 收起 ==========
(function () {
    var toggle = document.getElementById('pickupToggle');
    var section = document.getElementById('pickup');
    if (!toggle || !section) return;
    var label = toggle.querySelector('.pickup-toggle-text');

    function setOpen(open) {
        section.classList.toggle('is-open', open);
        toggle.setAttribute('aria-expanded', String(open));
        if (label) {
            label.textContent = open
                ? (toggle.getAttribute('data-open-text') || '收起')
                : (toggle.getAttribute('data-closed-text') || '展开');
        }
    }

    toggle.addEventListener('click', function () {
        setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });
})();

// 兼容旧调用（原先按钮写的是 onclick="showMore()"）
function showMore() {
    var toggle = document.getElementById('pickupToggle');
    if (toggle) toggle.click();
}