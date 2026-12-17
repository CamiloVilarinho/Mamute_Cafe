// Camada de dados do Mamute Café.
// Usa o Supabase quando config.js está preenchido; senão usa o modo
// demonstração (dados guardados no navegador).
(function () {
  "use strict";

  const cfg = window.MAMUTE_CONFIG || {};
  const usarSupabase = !!(cfg.SUPABASE_URL && cfg.SUPABASE_KEY);

  function erro(msg) {
    const e = new Error(msg);
    e.amigavel = true;
    return e;
  }

  // Converte erros do Supabase em mensagens em português
  function traduzErro(e) {
    if (!e) return e;
    const msg = e.message || String(e);
    if (/Failed to fetch|NetworkError|network/i.test(msg)) {
      return erro("Sem conexão com a internet. Verifique e tente de novo.");
    }
    if (/Invalid login credentials/i.test(msg)) return erro("E-mail ou senha incorretos.");
    if (/already registered|already been registered|already exists/i.test(msg)) return erro("Este e-mail já tem cadastro. Use outro e-mail.");
    if (/signups? not allowed|signup.*disabled/i.test(msg)) {
      return erro("O Supabase está bloqueando novos usuários. Ative \"Allow new users to sign up\" em Authentication > Sign In / Providers.");
    }
    if (/rate limit/i.test(msg)) {
      return erro("O Supabase limitou o envio de e-mails. Desligue \"Confirm email\" em Authentication > Sign In / Providers > Email e tente de novo.");
    }
    if (/Password should be at least|weak.?password/i.test(msg)) return erro("A senha precisa ter pelo menos 6 caracteres.");
    if (/invalid.*email|email.*invalid/i.test(msg)) return erro("E-mail inválido.");
    if (/same.*password|different from the old/i.test(msg)) return erro("A nova senha precisa ser diferente da atual.");
    if (/Email not confirmed/i.test(msg)) return erro("Este e-mail ainda não foi confirmado no Supabase.");
    if (/row-level security|permission denied/i.test(msg)) {
      return erro("Sem permissão. Confira se este e-mail está liberado como administrador.");
    }
    return erro(msg);
  }

  // ------------------------------------------------------------------
  // Supabase
  // ------------------------------------------------------------------
  function criarSupabase() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });

    async function run(promise) {
      const { data, error } = await promise;
      if (error) throw traduzErro(error);
      return data;
    }

    function caminhoDaFoto(url) {
      if (!url) return null;
      const marca = "/storage/v1/object/public/fotos/";
      const i = url.indexOf(marca);
      return i >= 0 ? decodeURIComponent(url.slice(i + marca.length)) : null;
    }

    return {
      modo: "supabase",

      async getConfig() {
        return run(sb.from("configuracoes").select("*").eq("id", 1).single());
      },
      async saveConfig(patch) {
        return run(sb.from("configuracoes").update(patch).eq("id", 1).select().single());
      },

      async listCategorias() {
        return run(sb.from("categorias").select("*").order("ordem").order("id"));
      },
      async saveCategoria(c) {
        const dados = { nome: c.nome, ordem: c.ordem || 0 };
        if (c.id) return run(sb.from("categorias").update(dados).eq("id", c.id).select().single());
        return run(sb.from("categorias").insert(dados).select().single());
      },
      async deleteCategoria(id) {
        return run(sb.from("categorias").delete().eq("id", id));
      },

      async listItens() {
        return run(sb.from("itens").select("*").order("ordem").order("nome"));
      },
      async saveItem(it) {
        const dados = {
          nome: it.nome,
          descricao: it.descricao || "",
          ingredientes: it.ingredientes || "",
          preco: it.preco,
          categoria_id: it.categoria_id || null,
          foto_url: it.foto_url || null,
          disponivel: it.disponivel !== false,
          ordem: it.ordem || 0,
        };
        if (it.id) return run(sb.from("itens").update(dados).eq("id", it.id).select().single());
        return run(sb.from("itens").insert(dados).select().single());
      },
      async setDisponivel(id, disponivel) {
        return run(sb.from("itens").update({ disponivel }).eq("id", id));
      },
      async deleteItem(item) {
        await run(sb.from("itens").delete().eq("id", item.id));
        await this.apagarFoto(item.foto_url);
      },
      async uploadFoto(blob) {
        const nome = `itens/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        await run(sb.storage.from("fotos").upload(nome, blob, { contentType: "image/jpeg", upsert: false }));
        return sb.storage.from("fotos").getPublicUrl(nome).data.publicUrl;
      },
      async apagarFoto(url) {
        const caminho = caminhoDaFoto(url);
        if (caminho) {
          try { await sb.storage.from("fotos").remove([caminho]); } catch (_) { /* ignora */ }
        }
      },

      async fazerPedido(p) {
        const data = await run(sb.rpc("fazer_pedido", {
          p_cliente_nome: p.cliente_nome,
          p_tipo: p.tipo,
          p_mesa: p.tipo === "mesa" ? p.mesa : null,
          p_observacao: p.observacao || "",
          p_itens: p.itens,
        }));
        return Array.isArray(data) ? data[0] : data;
      },
      async consultarPedido(token) {
        const data = await run(sb.rpc("consultar_pedido", { p_token: token }));
        return (Array.isArray(data) ? data[0] : data) || null;
      },

      async listPedidos(desdeISO, ateISO) {
        // busca em páginas para relatórios longos
        const todos = [];
        const passo = 1000;
        for (let de = 0; ; de += passo) {
          let q = sb.from("pedidos").select("*, pedido_itens(*)").gte("criado_em", desdeISO);
          if (ateISO) q = q.lt("criado_em", ateISO);
          const lote = await run(q.order("criado_em").range(de, de + passo - 1));
          todos.push(...lote);
          if (lote.length < passo) break;
        }
        return todos;
      },
      async atualizarPedido(id, patch) {
        return run(sb.from("pedidos").update(patch).eq("id", id));
      },
      onPedidos(cb) {
        const canal = sb
          .channel("pedidos-caixa")
          .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" },
            (ev) => cb({ tipo: ev.eventType, pedido: ev.new }))
          .subscribe();
        return () => sb.removeChannel(canal);
      },

      async login(email, senha) {
        await run(sb.auth.signInWithPassword({ email, password: senha }));
        if (!(await this.isAdmin())) {
          await sb.auth.signOut();
          throw erro("Este e-mail não está liberado como administrador do caixa.");
        }
      },
      async logout() {
        await sb.auth.signOut();
      },
      async sessao() {
        const { data } = await sb.auth.getSession();
        return data.session ? { email: data.session.user.email } : null;
      },
      async isAdmin() {
        return !!(await run(sb.rpc("is_admin")));
      },

      // ----- usuários do caixa -----
      async listarUsuarios() {
        return run(sb.rpc("listar_usuarios"));
      },
      async criarUsuario(email, senha) {
        // cliente separado para não trocar a sessão de quem está logado
        const temp = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "mamute-novo-usuario" },
        });
        const data = await run(temp.auth.signUp({ email, password: senha }));
        const user = data && data.user;
        if (!user || (Array.isArray(user.identities) && user.identities.length === 0)) {
          throw erro("Este e-mail já tem cadastro. Use outro e-mail.");
        }
        try { await temp.auth.signOut(); } catch (_) { /* ignora */ }
        await run(sb.rpc("adicionar_usuario", { p_user_id: user.id }));
      },
      async removerUsuario(userId) {
        return run(sb.rpc("remover_usuario", { p_user_id: userId }));
      },
      async trocarSenha(nova) {
        return run(sb.auth.updateUser({ password: nova }));
      },
    };
  }

  // ------------------------------------------------------------------
  // Modo demonstração (localStorage + aviso entre abas do navegador)
  // ------------------------------------------------------------------
  function criarDemo() {
    const CHAVE = "mamute_demo_v2";
    const canal = "BroadcastChannel" in window ? new BroadcastChannel("mamute_demo") : null;
    const ouvintes = new Set();

    function semente() {
      const agora = new Date().toISOString();
      return {
        seq: { categorias: 5, itens: 5, pedidos: 0, pedido_itens: 0 },
        configuracoes: { id: 1, nome_loja: "Mamute Café", num_mesas: 6, aceitando_pedidos: true },
        categorias: [
          { id: 1, nome: "Cafés", ordem: 1 },
          { id: 2, nome: "Chás", ordem: 2 },
          { id: 3, nome: "Sucos", ordem: 3 },
          { id: 4, nome: "Salgados", ordem: 4 },
          { id: 5, nome: "Doces e tortas", ordem: 5 },
        ],
        itens: [
          { id: 1, categoria_id: 1, nome: "Espresso", descricao: "Café espresso curto, feito na hora.", ingredientes: "Café 100% arábica", preco: 6, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
          { id: 2, categoria_id: 2, nome: "Chá de camomila", descricao: "Chá quente de camomila, servido em xícara.", ingredientes: "Flores de camomila e água", preco: 7, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
          { id: 3, categoria_id: 3, nome: "Suco de laranja", descricao: "Suco natural de laranja, 300 ml.", ingredientes: "Laranja (sem açúcar)", preco: 9, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
          { id: 4, categoria_id: 4, nome: "Pão de queijo", descricao: "Porção com 3 pães de queijo quentinhos.", ingredientes: "Polvilho, queijo, ovos, leite e óleo", preco: 5.5, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
          { id: 5, categoria_id: 5, nome: "Torta de limão", descricao: "Fatia de torta de limão com merengue.", ingredientes: "Massa de biscoito, leite condensado, limão, creme de leite, claras e açúcar", preco: 12, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
        ],
        pedidos: [],
      };
    }

    function ler() {
      try {
        const bruto = localStorage.getItem(CHAVE);
        if (bruto) return JSON.parse(bruto);
      } catch (_) { /* recomeça */ }
      const db = semente();
      gravar(db);
      return db;
    }
    function gravar(db) {
      try {
        localStorage.setItem(CHAVE, JSON.stringify(db));
      } catch (_) {
        throw erro("Memória do navegador cheia (modo demonstração). Use fotos menores.");
      }
    }
    function avisar(tipo, pedido) {
      const ev = { tipo, pedido };
      ouvintes.forEach((cb) => cb(ev));
      if (canal) canal.postMessage(ev);
    }
    if (canal) canal.onmessage = (m) => ouvintes.forEach((cb) => cb(m.data));
    // outras abas sem BroadcastChannel
    window.addEventListener("storage", (e) => {
      if (e.key === CHAVE && !canal) ouvintes.forEach((cb) => cb({ tipo: "UPDATE", pedido: null }));
    });

    const espera = (v) => new Promise((r) => setTimeout(() => r(v), 120));
    const copia = (v) => JSON.parse(JSON.stringify(v));
    const ordenar = (a, b) => (a.ordem || 0) - (b.ordem || 0) || String(a.nome).localeCompare(b.nome) || a.id - b.id;
    const diaSP = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

    return {
      modo: "demo",

      async getConfig() { return espera(copia(ler().configuracoes)); },
      async saveConfig(patch) {
        const db = ler();
        Object.assign(db.configuracoes, patch);
        gravar(db);
        return espera(copia(db.configuracoes));
      },

      async listCategorias() { return espera(copia(ler().categorias.sort(ordenar))); },
      async saveCategoria(c) {
        const db = ler();
        let reg = c.id && db.categorias.find((x) => x.id === c.id);
        if (reg) Object.assign(reg, { nome: c.nome, ordem: c.ordem || 0 });
        else { reg = { id: ++db.seq.categorias, nome: c.nome, ordem: c.ordem || 0 }; db.categorias.push(reg); }
        gravar(db);
        return espera(copia(reg));
      },
      async deleteCategoria(id) {
        const db = ler();
        db.categorias = db.categorias.filter((c) => c.id !== id);
        db.itens.forEach((i) => { if (i.categoria_id === id) i.categoria_id = null; });
        gravar(db);
        return espera();
      },

      async listItens() { return espera(copia(ler().itens.sort(ordenar))); },
      async saveItem(it) {
        const db = ler();
        const dados = {
          nome: it.nome, descricao: it.descricao || "", ingredientes: it.ingredientes || "", preco: Number(it.preco),
          categoria_id: it.categoria_id || null, foto_url: it.foto_url || null,
          disponivel: it.disponivel !== false, ordem: it.ordem || 0,
        };
        let reg = it.id && db.itens.find((x) => x.id === it.id);
        if (reg) Object.assign(reg, dados);
        else { reg = { id: ++db.seq.itens, criado_em: new Date().toISOString(), ...dados }; db.itens.push(reg); }
        gravar(db);
        return espera(copia(reg));
      },
      async setDisponivel(id, disponivel) {
        const db = ler();
        const reg = db.itens.find((x) => x.id === id);
        if (reg) reg.disponivel = disponivel;
        gravar(db);
        return espera();
      },
      async deleteItem(item) {
        const db = ler();
        db.itens = db.itens.filter((i) => i.id !== item.id);
        gravar(db);
        return espera();
      },
      async uploadFoto(blob) {
        return new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(fr.result);
          fr.onerror = () => rej(erro("Não foi possível ler a foto."));
          fr.readAsDataURL(blob);
        });
      },
      async apagarFoto() {},

      async fazerPedido(p) {
        const db = ler();
        const cfgLoja = db.configuracoes;
        const nome = String(p.cliente_nome || "").trim();
        if (!cfgLoja.aceitando_pedidos && !sessionStorage.getItem("mamute_demo_login")) throw erro("No momento não estamos aceitando pedidos pelo sistema.");
        if (!nome || nome.length > 60) throw erro("Informe seu nome (até 60 letras).");
        if (!["mesa", "balcao", "viagem"].includes(p.tipo)) throw erro("Tipo de pedido inválido.");
        if (p.tipo === "mesa" && !(p.mesa >= 1 && p.mesa <= cfgLoja.num_mesas)) throw erro("Mesa inválida.");
        if (!Array.isArray(p.itens) || !p.itens.length) throw erro("O pedido precisa ter itens.");

        const hoje = diaSP(Date.now());
        const numero = db.pedidos.filter((x) => diaSP(x.criado_em) === hoje)
          .reduce((m, x) => Math.max(m, x.numero), 0) + 1;
        const pedido = {
          id: ++db.seq.pedidos,
          token: (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)),
          numero, cliente_nome: nome, tipo: p.tipo, mesa: p.tipo === "mesa" ? p.mesa : null,
          observacao: String(p.observacao || "").trim().slice(0, 300),
          status: "recebido", pago: false, total: 0,
          criado_em: new Date().toISOString(), atualizado_em: new Date().toISOString(),
          pedido_itens: [],
        };
        for (const linha of p.itens) {
          const it = db.itens.find((x) => x.id === linha.item_id);
          if (!it || !it.disponivel) throw erro("Um dos itens não está mais disponível. Atualize o cardápio.");
          const qtd = Number(linha.quantidade);
          if (!(qtd >= 1 && qtd <= 50)) throw erro("Quantidade inválida.");
          pedido.pedido_itens.push({
            id: ++db.seq.pedido_itens, pedido_id: pedido.id, item_id: it.id, nome: it.nome,
            preco_unit: it.preco, quantidade: qtd, observacao: String(linha.observacao || "").trim().slice(0, 200),
          });
          pedido.total += it.preco * qtd;
        }
        pedido.total = Math.round(pedido.total * 100) / 100;
        db.pedidos.push(pedido);
        gravar(db);
        avisar("INSERT", copia(pedido));
        return espera({ pedido_id: pedido.id, numero, token: pedido.token, total: pedido.total });
      },
      async consultarPedido(token) {
        const p = ler().pedidos.find((x) => x.token === token);
        return espera(p ? { numero: p.numero, status: p.status, total: p.total } : null);
      },

      async listPedidos(desdeISO, ateISO) {
        const de = new Date(desdeISO).getTime();
        const ate = ateISO ? new Date(ateISO).getTime() : Infinity;
        return espera(copia(ler().pedidos.filter((p) => {
          const t = new Date(p.criado_em).getTime();
          return t >= de && t < ate;
        })));
      },
      async atualizarPedido(id, patch) {
        const db = ler();
        const p = db.pedidos.find((x) => x.id === id);
        if (p) Object.assign(p, patch, { atualizado_em: new Date().toISOString() });
        gravar(db);
        avisar("UPDATE", copia(p));
        return espera();
      },
      onPedidos(cb) {
        ouvintes.add(cb);
        return () => ouvintes.delete(cb);
      },

      async login(email) {
        const db = ler();
        db.usuarios = db.usuarios || [];
        if (!db.usuarios.length) {
          db.usuarios.push({ user_id: "demo-1", email: email || "demo@mamute", criado_em: new Date().toISOString(), ultimo_acesso: null });
        }
        const u = db.usuarios.find((x) => x.email === email) || db.usuarios[0];
        u.ultimo_acesso = new Date().toISOString();
        gravar(db);
        sessionStorage.setItem("mamute_demo_login", u.user_id);
        return espera();
      },
      async listarUsuarios() {
        const eu = sessionStorage.getItem("mamute_demo_login");
        return espera((ler().usuarios || []).map((u) => ({ ...u, sou_eu: u.user_id === eu })));
      },
      async criarUsuario(email, senha) {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw erro("E-mail inválido.");
        if (!senha || senha.length < 6) throw erro("A senha precisa ter pelo menos 6 caracteres.");
        const db = ler();
        db.usuarios = db.usuarios || [];
        if (db.usuarios.some((u) => u.email.toLowerCase() === email.toLowerCase())) throw erro("Este e-mail já tem cadastro. Use outro e-mail.");
        db.usuarios.push({ user_id: "demo-" + Date.now(), email, criado_em: new Date().toISOString(), ultimo_acesso: null });
        gravar(db);
        return espera();
      },
      async removerUsuario(userId) {
        if (userId === sessionStorage.getItem("mamute_demo_login")) throw erro("Você não pode remover o seu próprio usuário.");
        const db = ler();
        db.usuarios = (db.usuarios || []).filter((u) => u.user_id !== userId);
        gravar(db);
        return espera();
      },
      async trocarSenha(nova) {
        if (!nova || nova.length < 6) throw erro("A senha precisa ter pelo menos 6 caracteres.");
        return espera();
      },
      async logout() { sessionStorage.removeItem("mamute_demo_login"); },
      async sessao() { return sessionStorage.getItem("mamute_demo_login") ? { email: "demonstração" } : null; },
      async isAdmin() { return true; },
      resetar() { localStorage.removeItem(CHAVE); },
    };
  }

  window.Api = usarSupabase ? criarSupabase() : criarDemo();
})();
