(function () {
  'use strict';

  var form = document.getElementById('loginForm');
  var usernameInput = document.getElementById('usernameInput');
  var passwordInput = document.getElementById('passwordInput');
  var toggleBtn = document.getElementById('btnTogglePassword');
  var submitBtn = document.getElementById('btnLoginSubmit');
  var errorBox = document.getElementById('loginError');

  function showError(message) {
    if (!message) {
      errorBox.textContent = '';
      errorBox.classList.add('hidden');
      return;
    }
    errorBox.textContent = message;
    errorBox.classList.remove('hidden');
  }

  // Mostrar error si vino por redirección de formulario tradicional
  var params = new URLSearchParams(window.location.search);
  if (params.get('error') === '1') {
    showError('Usuario o contraseña incorrectos.');
  }

  if (toggleBtn && passwordInput) {
    toggleBtn.addEventListener('click', function () {
      var isHidden = passwordInput.type === 'password';
      passwordInput.type = isHidden ? 'text' : 'password';
      toggleBtn.textContent = isHidden ? 'Ocultar' : 'Ver';
      passwordInput.focus();
    });
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      showError('');

      var username = (usernameInput.value || '').trim();
      var password = passwordInput.value || '';

      if (!username || !password) {
        showError('Completá usuario y contraseña.');
        if (!username) usernameInput.focus();
        else passwordInput.focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Ingresando...';

      fetch('/api/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          username: username,
          password: password
        })
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            return { ok: res.ok, status: res.status, data: data };
          });
        })
        .then(function (result) {
          if (result.ok && result.data && result.data.ok) {
            window.location.replace('/');
            return;
          }
          showError(
            (result.data && result.data.error) ||
            'Usuario o contraseña incorrectos.'
          );
          passwordInput.value = '';
          passwordInput.focus();
        })
        .catch(function () {
          showError('No se pudo conectar con el servidor. Intentá nuevamente.');
        })
        .finally(function () {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Ingresar';
        });
    });
  }
})();
