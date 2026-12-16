// Funções usadas pelas duas telas
(function () {
  "use strict";

  const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

  window.U = {
    dinheiro: (v) => fmt.format(Number(v) || 0),

    // escapa texto antes de colocar no HTML
    esc(s) {
      return String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    },

    $: (sel, el) => (el || document).querySelector(sel),
    $$: (sel, el) => Array.from((el || document).querySelectorAll(sel)),

    toast(msg, tipo) {
      const t = document.createElement("div");
      t.className = "toast" + (tipo === "erro" ? " erro" : "");
      t.setAttribute("role", "status");
      t.textContent = msg;
      document.body.appendChild(t);
      setTimeout(() => t.remove(), tipo === "erro" ? 5000 : 2600);
    },

    msgErro(e) {
      console.error(e);
      return (e && e.amigavel && e.message) || "Algo deu errado. Tente novamente.";
    },

    hora: (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
    data: (iso) => new Date(iso).toLocaleDateString("pt-BR"),

    // reduz a foto para no máximo 900px e converte em JPEG (economiza espaço)
    redimensionarImagem(arquivo, max = 900) {
      return new Promise((res, rej) => {
        const url = URL.createObjectURL(arquivo);
        const img = new Image();
        img.onload = () => {
          const escala = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * escala);
          c.height = Math.round(img.height * escala);
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          c.toBlob((b) => (b ? res(b) : rej(new Error("Falha ao converter a foto."))), "image/jpeg", 0.82);
        };
        img.onerror = () => { URL.revokeObjectURL(url); rej(Object.assign(new Error("Arquivo de imagem inválido."), { amigavel: true })); };
        img.src = url;
      });
    },

    avisoDemo() {
      if (window.Api && window.Api.modo === "demo") {
        const d = document.createElement("div");
        d.className = "aviso-demo";
        d.textContent = "Modo demonstração: os dados ficam só neste navegador. Configure o Supabase para usar de verdade.";
        document.body.prepend(d);
      }
    },
  };
})();
