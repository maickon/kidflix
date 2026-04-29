// ============================================
// KidFlix - Main Application Logic
// ============================================

(function () {
  'use strict';

  // ── Verificar autenticação ──────────────────
  const sessao = KidFlixConfig.sessao;
  if (!localStorage.getItem(sessao.chave)) {
    window.location.href = 'login.html';
    return;
  }

  // ── Estado da aplicação ─────────────────────
  const state = {
    player: null,          // instância do YT.Player
    playerReady: false,
    canalIndex: 0,         // índice do canal ativo
    videoIndex: 0,         // índice do vídeo dentro do canal
    volume: KidFlixConfig.volumePadrao,
    numBuffer: '',         // buffer para digitação numérica
    numTimeout: null,
    tvMode: false,
    transicaoAtiva: false,
  };

  // ── Carregar estado salvo ───────────────────
  function carregarEstado() {
    const canalSalvo = parseInt(localStorage.getItem(sessao.canalChave));
    if (!isNaN(canalSalvo) && canalSalvo < KidFlixConfig.canais.length) {
      state.canalIndex = canalSalvo;
    }
    const videoSalvo = parseInt(localStorage.getItem(sessao.videoChave));
    if (!isNaN(videoSalvo)) {
      const canal = KidFlixConfig.canais[state.canalIndex];
      if (videoSalvo < canal.videos.length) state.videoIndex = videoSalvo;
    }
    const volSalvo = parseInt(localStorage.getItem(sessao.volumeChave));
    if (!isNaN(volSalvo) && volSalvo >= 0 && volSalvo <= 100) {
      state.volume = volSalvo;
    }
  }

  function salvarEstado() {
    localStorage.setItem(sessao.canalChave, state.canalIndex);
    localStorage.setItem(sessao.videoChave, state.videoIndex);
    localStorage.setItem(sessao.volumeChave, state.volume);
  }

  // ── Canal atual ─────────────────────────────
  function canalAtual() {
    return KidFlixConfig.canais[state.canalIndex];
  }

  function videoAtualId() {
    const canal = canalAtual();
    return canal.videos[state.videoIndex];
  }

  // ── Inicializar YouTube IFrame API ──────────
  window.onYouTubeIframeAPIReady = function () {
    state.player = new YT.Player('yt-player', {
      height: '100%',
      width: '100%',
      videoId: videoAtualId(),
      playerVars: {
        autoplay: 1,
        mute: 0,
        controls: 0,          // sem controles nativos
        disablekb: 1,         // sem teclado nativo
        fs: 0,                // sem botão fullscreen
        modestbranding: 1,    // logo mínimo (ainda necessário)
        rel: 0,               // sem vídeos relacionados
        iv_load_policy: 3,    // sem anotações
        showinfo: 0,          // sem título/info (legado mas ajuda)
        enablejsapi: 1,
        origin: window.location.origin,
        playsinline: 1,
        cc_load_policy: 0,    // sem legendas automáticas
        hl: 'pt',
        widget_referrer: window.location.origin,
      },
      events: {
        onReady: onPlayerReady,
        onStateChange: onPlayerStateChange,
        onError: onPlayerError,
      }
    });
  };

  function onPlayerReady(event) {
    state.playerReady = true;
    event.target.setVolume(state.volume);

    // Tenta play com som. Se o navegador bloquear (política autoplay),
    // muta, dá play e logo depois desmuta — workaround padrão.
    const tryPlay = () => {
      event.target.unMute();
      event.target.setVolume(state.volume);
      event.target.playVideo();
    };

    // Primeira tentativa direta
    event.target.playVideo();

    // Fallback muted → unmuted após curto delay
    setTimeout(() => {
      const playerState = event.target.getPlayerState();
      // -1 = não iniciado, 5 = em pausa por política
      if (playerState === -1 || playerState === 5 || playerState === 2) {
        event.target.mute();
        event.target.playVideo();
        setTimeout(() => {
          event.target.unMute();
          event.target.setVolume(state.volume);
        }, 300);
      }
    }, 800);

    atualizarUI();
    aplicarOverlay();
    renderizarVolumeBar();
  }

  function onPlayerStateChange(event) {
    // YT.PlayerState.ENDED = 0
    if (event.data === YT.PlayerState.ENDED) {
      proximoVideo();
    }
  }

  function onPlayerError(event) {
    console.warn('KidFlix player error:', event.data);
    // Pular para próximo vídeo em caso de erro
    setTimeout(proximoVideo, 1500);
  }

  // ── Navegação de Vídeos ─────────────────────
  function proximoVideo() {
    const canal = canalAtual();
    const nextVideoIndex = state.videoIndex + 1;

    if (nextVideoIndex >= canal.videos.length) {
      // Canal encerrado — avança para o próximo em loop infinito
      const nextCanal = (state.canalIndex + 1) % KidFlixConfig.canais.length;
      irParaCanal(nextCanal);
    } else {
      state.videoIndex = nextVideoIndex;
      salvarEstado();
      carregarVideoComTransicao(videoAtualId());
    }
  }

  function carregarVideoComTransicao(videoId) {
    if (KidFlixConfig.transicoes.ativo && !state.transicaoAtiva) {
      mostrarTransicao(() => {
        carregarVideo(videoId);
      });
    } else {
      carregarVideo(videoId);
    }
  }

  function carregarVideo(videoId) {
    if (state.playerReady && state.player) {
      state.player.loadVideoById(videoId);
      state.player.setVolume(state.volume);
    }
  }

  // ── Navegação de Canais ─────────────────────
  function irParaCanal(indice, mostrarFeedback = true) {
    const total = KidFlixConfig.canais.length;
    state.canalIndex = ((indice % total) + total) % total;
    state.videoIndex = 0;
    salvarEstado();

    if (mostrarFeedback) exibirFeedbackCanal();
    atualizarUI();

    if (KidFlixConfig.transicoes.ativo) {
      mostrarTransicao(() => {
        carregarVideo(videoAtualId());
      });
    } else {
      carregarVideo(videoAtualId());
    }
  }

  // ── Parser de duração de GIF ────────────────
  async function getGifDuration(src) {
    try {
      const res = await fetch(src);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const data = new Uint8Array(buf);
      let totalDelay = 0;
      let i = 13;

      // Pula Global Color Table se existir
      if (data[10] & 0x80) i += 3 * (1 << ((data[10] & 0x07) + 1));

      while (i < data.length) {
        if (data[i] === 0x3B) break; // GIF trailer

        if (data[i] === 0x21 && data[i + 1] === 0xF9) {
          // Graphic Control Extension — delay em 1/100s little-endian
          totalDelay += (data[i + 4] | (data[i + 5] << 8));
          i += 8;
        } else if (data[i] === 0x21) {
          i += 2;
          while (i < data.length && data[i] !== 0) i += data[i] + 1;
          i++;
        } else if (data[i] === 0x2C) {
          const hasLCT = data[i + 9] & 0x80;
          i += 10 + (hasLCT ? 3 * (1 << ((data[i + 9] & 0x07) + 1)) : 0) + 1;
          while (i < data.length && data[i] !== 0) i += data[i] + 1;
          i++;
        } else {
          i++;
        }
      }
      // Delay está em centissegundos; converte para ms. Mínimo 100ms por frame.
      return totalDelay > 0 ? totalDelay * 10 : null;
    } catch {
      return null;
    }
  }

  // ── Overlay de Transição ────────────────────
  async function mostrarTransicao(callback) {
    const cfg = KidFlixConfig.transicoes;
    if (!cfg.ativo || !cfg.elementos.length) {
      callback();
      return;
    }

    state.transicaoAtiva = true;
    const overlay  = document.getElementById('transition-overlay');
    const imgEl    = document.getElementById('transition-img');
    const videoEl  = document.getElementById('transition-video');

    // Escolhe elemento aleatório
    const el = cfg.elementos[Math.floor(Math.random() * cfg.elementos.length)];

    // Reseta mídia anterior
    imgEl.style.display   = 'none';
    imgEl.src             = '';
    videoEl.style.display = 'none';
    videoEl.pause();
    videoEl.src           = '';

    overlay.classList.add('active');

    const finalize = () => {
      overlay.classList.remove('active');
      imgEl.style.display   = 'none';
      imgEl.src             = '';
      videoEl.style.display = 'none';
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.onended       = null;
      state.transicaoAtiva  = false;
      callback();
    };

    if (el.tipo === 'video') {
      videoEl.style.display = 'block';
      videoEl.src = el.src;
      videoEl.currentTime = 0;
      videoEl.play().catch(() => {});

      // Safety timeout de 30s caso o vídeo não termine
      const safetyTimer = setTimeout(finalize, 30000);
      videoEl.onended = () => { clearTimeout(safetyTimer); finalize(); };

    } else if (el.tipo === 'gif') {
      imgEl.style.display = 'block';
      imgEl.src = el.src;

      // Tenta ler duração real do GIF (apenas para arquivos locais; CORS bloqueia externos)
      let duracao = el.duracao || cfg.duracao;
      const isLocal = !el.src.startsWith('http');
      if (isLocal) {
        const gifDur = await getGifDuration(el.src);
        if (gifDur) duracao = gifDur;
      }
      setTimeout(finalize, duracao);

    } else {
      // tipo === "imagem"
      imgEl.style.display = 'block';
      imgEl.src = el.src;
      setTimeout(finalize, el.duracao || cfg.duracao);
    }
  }

  // ── Feedback de Canal ───────────────────────
  let feedbackTimeout = null;
  function exibirFeedbackCanal() {
    const canal = canalAtual();
    const fb = document.getElementById('channel-feedback');
    document.getElementById('cfNum').textContent = String(canal.id).padStart(2, '0');
    document.getElementById('cfName').textContent = canal.nome;
    document.getElementById('cfIcon').textContent = canal.icone || '📺';

    fb.classList.add('show');
    clearTimeout(feedbackTimeout);
    feedbackTimeout = setTimeout(() => fb.classList.remove('show'), 2800);
  }

  // ── Atualizar UI Topbar ─────────────────────
  function atualizarUI() {
    const canal = canalAtual();
    document.getElementById('topChannelNum').textContent = canal.id;
    document.getElementById('topChannelIcon').textContent = canal.icone || '📺';
    document.getElementById('topChannelName').textContent = canal.nome;
    renderizarListaCanais();
  }

  // ── Overlay de TV ───────────────────────────
  function aplicarOverlay() {
    const overlay = document.getElementById('tv-overlay');
    const efeito = KidFlixConfig.overlay.efeito;
    overlay.className = '';
    if (efeito && efeito !== 'none') {
      overlay.classList.add(efeito);
    }
  }

  // ── Volume Bar ──────────────────────────────
  function renderizarVolumeBar() {
    const bar = document.getElementById('volumeBar');
    const segs = 8;
    bar.innerHTML = '';
    const ativos = Math.round((state.volume / 100) * segs);
    for (let i = 0; i < segs; i++) {
      const seg = document.createElement('div');
      seg.className = 'volume-bar-seg' + (i < ativos ? ' active' : '');
      const h = 8 + (i * (14 / segs));
      seg.style.height = h + 'px';
      bar.appendChild(seg);
    }
  }

  // ── Lista de Canais ─────────────────────────
  function renderizarListaCanais() {
    const lista = document.getElementById('channelsList');
    lista.innerHTML = '';
    KidFlixConfig.canais.forEach((canal, i) => {
      const ativo = i === state.canalIndex;
      const item = document.createElement('div');
      item.className = 'channel-item' + (ativo ? ' active' : '');
      if (canal.cor) {
        item.style.setProperty('--canal-cor', canal.cor);
        if (ativo) {
          item.style.borderColor = canal.cor;
          item.style.background = canal.cor + '18';
          item.style.boxShadow = `0 0 0 1px ${canal.cor}, 0 4px 20px ${canal.cor}22`;
        }
      }
      item.innerHTML = `
        <span class="ci-num">${canal.id}</span>
        <span class="ci-icon">${canal.icone || '📺'}</span>
        <span class="ci-name">${canal.nome}</span>
        ${ativo ? '<span class="ci-playing">▶ AO VIVO</span>' : ''}
      `;
      item.addEventListener('click', () => {
        irParaCanal(i);
        KidFlix.closeChannelMenu();
      });
      lista.appendChild(item);
    });
  }

  // ── Digitação Numérica ──────────────────────
  function processarDigitoCanal(digito) {
    clearTimeout(state.numTimeout);
    state.numBuffer += String(digito);

    const display = document.getElementById('channel-input-display');
    display.textContent = state.numBuffer;
    display.classList.add('active');

    state.numTimeout = setTimeout(() => {
      const num = parseInt(state.numBuffer);
      state.numBuffer = '';
      display.classList.remove('active');

      const idx = KidFlixConfig.canais.findIndex(c => c.id === num);
      if (idx !== -1) {
        irParaCanal(idx);
      } else {
        // Piscar display indicando canal inválido
        display.textContent = '✕';
        display.style.color = '#ff6b6b';
        setTimeout(() => {
          display.classList.remove('active');
          display.style.color = '';
        }, 800);
      }
    }, 1200);
  }

  // ── Teclado Físico ──────────────────────────
  document.addEventListener('keydown', (e) => {
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        e.preventDefault();
        irParaCanal(state.canalIndex + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        e.preventDefault();
        irParaCanal(state.canalIndex - 1);
        break;
      case '+':
        KidFlix.volUp();
        break;
      case '-':
        KidFlix.volDown();
        break;
      default:
        if (/^[0-9]$/.test(e.key)) {
          processarDigitoCanal(parseInt(e.key));
        }
    }
  });

  // ── Fullscreen change ──────────────────────
  function onFullscreenChange() {
    const isFullscreen = !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement
    );
    state.tvMode = isFullscreen;
    document.body.classList.toggle('tv-mode', isFullscreen);

    const btn = document.querySelector('.btn-icon[title="Modo TV"]');
    if (btn) btn.textContent = isFullscreen ? '⬛' : '📺';
  }
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  document.addEventListener('mozfullscreenchange', onFullscreenChange);

  // ── Modais – fechar ao clicar fora ─
  document.getElementById('channels-modal').addEventListener('click', function (e) {
    if (e.target === this) KidFlix.closeChannelMenu();
  });
  document.getElementById('cast-modal').addEventListener('click', function (e) {
    if (e.target === this) KidFlix.closeCastModal();
  });
  document.getElementById('logout-modal').addEventListener('click', function (e) {
    if (e.target === this) KidFlix.cancelLogout();
  });

  // ── API Pública (chamada pelo HTML) ─────────
  window.KidFlix = {

    nextChannel() {
      irParaCanal(state.canalIndex + 1);
    },

    prevChannel() {
      irParaCanal(state.canalIndex - 1);
    },

    remoteNumPress(n) {
      // Feedback visual no botão
      const btns = document.querySelectorAll('.btn-num');
      btns.forEach(b => { if (b.textContent == n) { b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 200); } });
      processarDigitoCanal(n);
    },

    volUp() {
      state.volume = Math.min(100, state.volume + 10);
      if (state.playerReady) state.player.setVolume(state.volume);
      salvarEstado();
      renderizarVolumeBar();
    },

    volDown() {
      state.volume = Math.max(0, state.volume - 10);
      if (state.playerReady) state.player.setVolume(state.volume);
      salvarEstado();
      renderizarVolumeBar();
    },

    openChannelMenu() {
      renderizarListaCanais();
      document.getElementById('channels-modal').classList.add('open');
    },

    closeChannelMenu() {
      document.getElementById('channels-modal').classList.remove('open');
    },

    toggleTvMode() {
      const isFullscreen = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement
      );

      if (!isFullscreen) {
        const el = document.documentElement;
        const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen;
        if (fn) fn.call(el).catch(() => {});
      } else {
        const fn = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen;
        if (fn) fn.call(document).catch(() => {});
      }
    },

    startCast() {
      document.getElementById('cast-modal').classList.add('open');
    },

    closeCastModal() {
      document.getElementById('cast-modal').classList.remove('open');
    },

    logout() {
      document.getElementById('logout-modal').classList.add('open');
    },

    cancelLogout() {
      document.getElementById('logout-modal').classList.remove('open');
    },

    confirmLogout() {
      localStorage.removeItem(sessao.chave);
      window.location.href = 'login.html';
    }
  };

  // ── Inicialização ───────────────────────────
  carregarEstado();
  // A renderização do player é acionada pelo callback onYouTubeIframeAPIReady
  // Se a API já carregou antes do script (cache), disparar manualmente
  if (typeof YT !== 'undefined' && YT.Player) {
    window.onYouTubeIframeAPIReady();
  }

})();