// ============================================
// KidFlix - Login Logic
// ============================================

(function () {
  'use strict';

  // Redirecionar se já autenticado
  const sessao = KidFlixConfig.sessao;
  if (localStorage.getItem(sessao.chave)) {
    window.location.href = 'index.html';
  }

  // Gerar estrelas no fundo
  function gerarEstrelas() {
    const container = document.getElementById('stars');
    for (let i = 0; i < 80; i++) {
      const star = document.createElement('div');
      star.className = 'star';
      const size = Math.random() * 3 + 1;
      star.style.cssText = `
        left: ${Math.random() * 100}%;
        top: ${Math.random() * 100}%;
        width: ${size}px;
        height: ${size}px;
        --dur: ${Math.random() * 3 + 2}s;
        --op: ${Math.random() * 0.5 + 0.3};
        animation-delay: ${Math.random() * 4}s;
      `;
      container.appendChild(star);
    }
  }
  gerarEstrelas();

  // Validação básica de e-mail
  function isEmailValido(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  }

  // Simula chamada à API mock de autenticação
  async function validarEmailApi(email) {
    if (KidFlixConfig.authApi.mock) {
      return new Promise(resolve => setTimeout(() => resolve({ success: true }), 900));
    }
    const res = await fetch(KidFlixConfig.authApi.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    return res.json();
  }

  // Handler do login
  window.handleLogin = async function () {
    const input = document.getElementById('emailInput');
    const btnEntrar = document.getElementById('btnEntrar');
    const btnText = btnEntrar.querySelector('.btn-text');
    const btnLoading = btnEntrar.querySelector('.btn-loading');
    const errorMsg = document.getElementById('errorMsg');

    const email = input.value.trim();

    // Ocultar erro anterior
    errorMsg.classList.add('hidden');

    if (!isEmailValido(email)) {
      errorMsg.classList.remove('hidden');
      input.focus();
      input.style.borderColor = '#ff6b6b';
      setTimeout(() => { input.style.borderColor = ''; }, 2000);
      return;
    }

    // Estado de loading
    btnEntrar.disabled = true;
    btnText.classList.add('hidden');
    btnLoading.classList.remove('hidden');
    btnLoading.classList.add('visible');

    try {
      const resultado = await validarEmailApi(email);

      if (resultado.success) {
        // Persistir sessão
        localStorage.setItem(sessao.chave, JSON.stringify({
          email,
          loginAt: Date.now()
        }));

        // Animação de sucesso antes de redirecionar
        document.querySelector('.login-card').style.transform = 'scale(1.03)';
        document.querySelector('.login-card').style.transition = 'transform 0.3s';
        setTimeout(() => {
          window.location.href = 'index.html';
        }, 400);
      }
    } catch (e) {
      // Em caso de erro na API, ainda permite acesso (mock)
      localStorage.setItem(sessao.chave, JSON.stringify({
        email,
        loginAt: Date.now()
      }));
      window.location.href = 'index.html';
    }
  };

  // Enter no input também aciona login
  document.getElementById('emailInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') window.handleLogin();
  });

})();
