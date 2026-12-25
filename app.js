firebase.initializeApp(firebaseConfig);
const auth = firebase.auth(), db = firebase.firestore();
const $ = id => document.getElementById(id);
let logado = false, trocandoSenha = false;

async function carregarIgrejas() {
  try {
    const [ig, ci] = await Promise.all([db.collection('igreja').get(), db.collection('cidade').get()]);
    const cidades = {};
    ci.forEach(d => { const c = d.data(); cidades[d.id] = c.cid_nome; if (c.cidade_id !== undefined) cidades[c.cidade_id] = c.cid_nome; });
    ig.docs.map(d => ({ id: d.id, nome: [d.data().igr_nome, cidades[d.data().igr_cid_id]].filter(Boolean).join(' - ') }))
      .sort((a, b) => a.nome.localeCompare(b.nome))
      .forEach(o => $('comum').add(new Option(o.nome, o.id)));
  } catch (e) { $('msg').textContent = 'Não foi possível carregar as igrejas.'; console.error(e); }
}
const agora = () => $('agora').value = new Date().toLocaleString('pt-BR');

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const respostas = {};
  $('form').querySelectorAll('[name]').forEach(c => {
    if (c.type === 'radio' && !c.checked) return;
    respostas[c.name] = c.value.trim();
  });
  // campos "Se sim, especificar"
  $('form').querySelectorAll('textarea[data-detalhe]').forEach(t => {
    respostas[t.closest('fieldset').querySelector('legend').textContent + ' (detalhe)'] = t.value.trim();
    delete respostas[t.name];
  });
  if (respostas['Autoriza o tratamento dos dados pessoais, conforme a Lei Geral de Proteção de Dados (LGPD – Lei nº 13.709/2018)?'] !== 'Sim') {
    $('msg').textContent = 'Para enviar, é preciso autorizar o tratamento dos dados (LGPD).'; return;
  }
  $('enviar').disabled = true;
  try {
    await db.collection('inscricao').add({
      respostas,
      igreja_id: $('comum').value,
      igreja_nome: $('comum').selectedOptions[0].text,
      criado_em: firebase.firestore.FieldValue.serverTimestamp()
    });
    $('form').reset(); agora();
    $('msg').textContent = 'Inscrição enviada! A confirmação será feita por telefone.';
  } catch (err) { $('msg').textContent = 'Erro ao enviar. Tente novamente.'; console.error(err); }
  $('enviar').disabled = false;
});

function abrir(pagina) {
  const ficha = pagina === 'ficha';
  $('ficha').hidden = !ficha; $('quadro').hidden = ficha;
  if (!ficha) $('quadro').src = pagina + '?t=' + Date.now();
  $('menu').querySelectorAll('button').forEach(b => b.classList.toggle('ativo', b.dataset.page === pagina));
}
$('menu').addEventListener('click', e => { if (e.target.dataset.page) abrir(e.target.dataset.page); });

// ===== Login (somente administradores) =====
$('btnLogin').addEventListener('click', () => {
  if (logado) return auth.signOut();
  $('erro').textContent = ''; $('dlg').showModal();
});
$('logoutBtn').addEventListener('click', () => auth.signOut()); // usado pelas páginas internas
$('fechar').addEventListener('click', () => { $('dlg').close(); if (trocandoSenha) auth.signOut(); });

function liberar() {
  logado = true; trocandoSenha = false;
  // as páginas de cadastro usam isto para registrar quem alterou
  sessionStorage.setItem('usuarioLogado', JSON.stringify({ docId: auth.currentUser.uid }));
  $('menu').hidden = false; $('btnLogin').textContent = 'Sair'; $('dlg').close();
}

auth.onAuthStateChanged(async user => {
  if (!user) {
    logado = false; trocandoSenha = false;
    $('menu').hidden = true; $('btnLogin').textContent = 'Login';
    $('camposLogin').hidden = false; $('campoNova').hidden = true;
    abrir('ficha'); return;
  }
  const doc = await db.collection('usuario').doc(user.uid).get().catch(() => null);
  if (!doc || !doc.exists || doc.data().usu_admin !== true) {
    $('erro').textContent = 'Usuário sem permissão de acesso.'; return auth.signOut();
  }
  if (doc.data().usu_primeiro_acesso === true) {
    trocandoSenha = true;
    $('camposLogin').hidden = true; $('campoNova').hidden = false; $('tituloDlg').textContent = 'Primeiro acesso';
    if (!$('dlg').open) $('dlg').showModal();
    return;
  }
  liberar();
});

$('formLogin').addEventListener('submit', async e => {
  e.preventDefault(); $('erro').textContent = '';
  try {
    if (trocandoSenha) {
      await auth.currentUser.updatePassword($('nova').value);
      await db.collection('usuario').doc(auth.currentUser.uid).update({ usu_primeiro_acesso: false });
      liberar();
    } else {
      await auth.signInWithEmailAndPassword($('email').value.trim(), $('senha').value);
    }
    $('senha').value = ''; $('nova').value = '';
  } catch (err) { $('erro').textContent = 'Não foi possível entrar. Confira os dados.'; console.error(err); }
});

agora();
carregarIgrejas();
