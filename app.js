firebase.initializeApp(firebaseConfig);
const auth = firebase.auth(), db = firebase.firestore();
const $ = id => document.getElementById(id);
let logado = false;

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
$('fechar').addEventListener('click', () => { $('dlg').close(); });

function liberar() {
  logado = true;
  // as páginas de cadastro usam isto para registrar quem alterou
  sessionStorage.setItem('usuarioLogado', JSON.stringify({ docId: auth.currentUser.uid }));
  $('menu').hidden = false; $('btnLogin').textContent = 'Sair'; $('dlg').close();
}

auth.onAuthStateChanged(async user => {
  if (!user) {
    logado = false;
    $('menu').hidden = true; $('btnLogin').textContent = 'Login';
    abrir('ficha'); return;
  }
  const doc = await db.collection('usuario').doc(user.uid).get().catch(() => null);
  if (!doc || !doc.exists || doc.data().usu_admin !== true) {
    $('erro').textContent = 'Usuário sem permissão de acesso.'; return auth.signOut();
  }
  // campo ausente ou verdadeiro: precisa recadastrar a senha
  if (doc.data().usu_primeiro_acesso !== false) {
    window.location.href = 'primeiro_acesso.html';
    return;
  }
  liberar();
});

$('formLogin').addEventListener('submit', async e => {
  e.preventDefault(); $('erro').textContent = '';
  try {
    await auth.signInWithEmailAndPassword($('email').value.trim(), $('senha').value);
    $('senha').value = '';
  } catch (err) { $('erro').textContent = 'Não foi possível entrar. Confira os dados.'; console.error(err); }
});

