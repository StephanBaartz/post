// Früh setzen, damit beim Laden nichts aufblitzt.
(function () { var t = 'system'; try { t = JSON.parse(localStorage.getItem('post.thema')) || 'system'; } catch (e) {} if (t !== 'system') document.documentElement.setAttribute('data-theme', t); })();
