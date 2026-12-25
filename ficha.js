// Ficha de inscrição (usa db e $ definidos em app.js)
const F = $('form');
const campo = n => F.querySelector(`[name="${n}"]`);
const campos = () => [...F.querySelectorAll('[name]')];
const semAcento = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ENDERECO = { ins_endereco: 'logradouro', ins_bairro: 'bairro', ins_cidade: 'localidade' };
let atual = { id: null, codigo: null, email: null, data: null }, igrejas = [];
const avisar = t => $('msg').textContent = t;

// ----- Comum Congregação com filtro -----
function filtrar() {
  const palavras = semAcento($('filtro').value).split(/\s+/).filter(Boolean), sel = $('comum').value;
  const lista = igrejas.filter(o => o.id === sel || palavras.every(p => semAcento(o.nome).includes(p)));
  $('comum').replaceChildren(new Option(palavras.length ? `Selecione... (${lista.length})` : 'Selecione...', ''), ...lista.map(o => new Option(o.nome, o.id)));
  $('comum').value = sel;
}
async function carregarIgrejas() {
  try {
    const [ig, ci] = await Promise.all([db.collection('igreja').get(), db.collection('cidade').get()]);
    const cidades = {};
    ci.docs.forEach(d => cidades[d.id] = d.data().cid_nome);
    igrejas = ig.docs.map(d => ({ id: d.id, nome: [d.data().igr_nome, cidades[d.data().igr_cid_id]].filter(Boolean).join(' - ') }))
      .sort((a, b) => a.nome.localeCompare(b.nome));
    filtrar();
  } catch (e) { avisar('Não foi possível carregar as igrejas.'); console.error(e); }
}
$('filtro').addEventListener('input', filtrar);

// ----- Idade -----
function calcularIdade() {
  const v = campo('ins_data_nascimento').value;
  let idade = '';
  if (v) {
    const n = new Date(v + 'T00:00'), h = new Date();
    idade = h.getFullYear() - n.getFullYear();
    if (h < new Date(h.getFullYear(), n.getMonth(), n.getDate())) idade--;
    if (idade < 0 || idade > 120) idade = '';
  }
  campo('ins_idade').value = idade;
}
campo('ins_data_nascimento').addEventListener('input', calcularIdade);

// ----- CEP (ViaCEP) -----
function liberarEndereco() { Object.keys(ENDERECO).forEach(n => campo(n).readOnly = false); }
campo('ins_cep').addEventListener('input', async () => {
  const cep = campo('ins_cep').value.replace(/\D/g, '');
  liberarEndereco(); $('cepMsg').textContent = '';
  if (cep.length !== 8) return;
  $('cepMsg').textContent = 'Consultando CEP...';
  try {
    const r = await (await fetch(`https://viacep.com.br/ws/${cep}/json/`)).json();
    if (r.erro) throw new Error('CEP não encontrado');
    if (campo('ins_cep').value.replace(/\D/g, '') !== cep) return;
    for (const [n, k] of Object.entries(ENDERECO)) { campo(n).value = r[k] || ''; campo(n).readOnly = !!r[k]; }
    $('cepMsg').textContent = '';
  } catch (e) { $('cepMsg').textContent = 'Não foi possível consultar o CEP. Preencha o endereço.'; }
});

// ----- Gravação -----
async function chave(email, codigo) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.toLowerCase() + '|' + codigo));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const novoCodigo = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');

async function salvar(completa) {
  const dados = {};
  campos().forEach(c => {
    if (c.type === 'radio') { if (!(c.name in dados)) dados[c.name] = ''; if (c.checked) dados[c.name] = c.value; }
    else dados[c.name] = c.value.trim();
  });
  dados.ins_idade = dados.ins_idade === '' ? null : Number(dados.ins_idade);
  if (!dados.ins_email_contato || !campo('ins_email_contato').checkValidity() || !dados.ins_nome_crianca)
    return avisar('Informe o e-mail para contato e o nome da criança.');
  if (completa && dados.ins_autoriza_tratamento_dados !== 'Sim')
    return avisar('Para enviar, é preciso autorizar o tratamento dos dados (LGPD).');
  const ref = atual.id ? db.collection('inscricao').doc(atual.id) : db.collection('inscricao').doc();
  const codigo = atual.codigo || novoCodigo();
  dados.ins_codigo = codigo;
  dados.ins_status = completa ? 'completa' : 'parcial';
  dados.ins_data_inscricao = atual.data || (completa ? firebase.firestore.FieldValue.serverTimestamp() : null);
  $('enviar').disabled = $('parcial').disabled = true;
  try {
    const lote = db.batch();
    lote.set(ref, dados);
    lote.set(db.collection('acesso').doc(await chave(dados.ins_email_contato, codigo)),
      { filhos: { [ref.id]: dados.ins_nome_crianca } }, { merge: true });
    await lote.commit();
    await abrirInscricao(ref.id);
    avisar((completa ? 'Inscrição enviada! ' : 'Dados salvos. ') + 'ANOTE seu código de acesso: ' + codigo);
    alert('Anote o código de acesso: ' + codigo + '\nCom ele e o e-mail você consulta a inscrição.');
  } catch (e) { avisar('Erro ao salvar. Tente novamente.'); console.error(e); travar(); }
}

// completa: não volta a ser parcial (mantém a data da inscrição)
function travar() { $('enviar').disabled = false; $('parcial').disabled = !!atual.data; $('enviar').textContent = atual.data ? 'Salvar alterações' : 'Enviar inscrição'; }

async function abrirInscricao(id) {
  const d = (await db.collection('inscricao').doc(id).get()).data();
  F.querySelectorAll('[name]').forEach(c => {
    if (c.type === 'radio') c.checked = d[c.name] === c.value;
    else c.value = d[c.name] ?? '';
  });
  $('filtro').value = ''; filtrar(); $('comum').value = d.ins_igr_id || '';
  liberarEndereco();
  atual = { id, codigo: d.ins_codigo, email: d.ins_email_contato, data: d.ins_data_inscricao || null };
  campo('ins_email_contato').readOnly = true;
  $('agora').value = atual.data ? atual.data.toDate().toLocaleString('pt-BR') : 'Ainda não enviada';
  travar();
}

$('consultar').addEventListener('click', async () => {
  const email = $('cEmail').value.trim(), codigo = $('cCodigo').value.trim().toUpperCase(), box = $('resultado');
  box.textContent = 'Consultando...';
  try {
    const doc = email && codigo ? await db.collection('acesso').doc(await chave(email, codigo)).get() : null;
    if (!doc || !doc.exists) { box.textContent = 'Nada encontrado. Confira o e-mail e o código.'; return; }
    const filhos = Object.entries(doc.data().filhos);
    box.replaceChildren();
    if (filhos.length === 1) return abrirInscricao(filhos[0][0]);
    box.append('Escolha a criança:');
    filhos.forEach(([id, nome]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = nome; b.onclick = () => abrirInscricao(id);
      box.append(b);
    });
  } catch (e) { box.textContent = 'Erro ao consultar.'; console.error(e); }
});

// mantém e-mail e código, para os irmãos ficarem na mesma consulta
$('nova').addEventListener('click', () => {
  const { email, codigo } = atual;
  F.reset(); liberarEndereco(); filtrar(); avisar(''); $('cepMsg').textContent = ''; $('resultado').textContent = '';
  atual = { id: null, codigo, email, data: null };
  campo('ins_email_contato').readOnly = !!email;
  if (email) campo('ins_email_contato').value = email;
  $('agora').value = new Date().toLocaleString('pt-BR');
  travar();
});

$('parcial').addEventListener('click', () => salvar(false));
F.addEventListener('submit', e => { e.preventDefault(); salvar(true); });
$('agora').value = new Date().toLocaleString('pt-BR');
carregarIgrejas();
