// Ficha de inscrição (usa db e $ definidos em app.js)
const F = $('form');
const campo = n => F.querySelector(`[name="${n}"]`);
const campos = () => [...F.querySelectorAll('[name]')];
const semAcento = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ENDERECO = { ins_endereco: 'logradouro', ins_bairro: 'bairro', ins_cidade: 'localidade' };
let atual = { id: null, email: null, data: null }, igrejas = [];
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
    travar();
  } catch (e) { $('cepMsg').textContent = 'Não foi possível consultar o CEP. Preencha o endereço.'; }
});

// ----- Gravação -----
// chave da consulta: e-mail + nome da criança (ignora acentos, maiúsculas e espaços extras)
async function chave(email, nome) {
  const texto = email.trim().toLowerCase() + '|' + semAcento(nome).trim().replace(/\s+/g, ' ');
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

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
  dados.ins_status = completa ? 'completa' : 'parcial';
  dados.ins_data_inscricao = atual.data || (completa ? firebase.firestore.FieldValue.serverTimestamp() : null);
  $('enviar').disabled = true;
  try {
    const acesso = db.collection('acesso').doc(await chave(dados.ins_email_contato, dados.ins_nome_crianca));
    if (!atual.id && (await acesso.get()).exists) {
      avisar('Essa criança já tem cadastro com este e-mail. Use o botão Consultar, no início da ficha.');
      return travar();
    }
    const lote = db.batch();
    lote.set(ref, dados);
    lote.set(acesso,
      { filhos: { [ref.id]: dados.ins_nome_crianca } }, { merge: true });
    await lote.commit();
    await abrirInscricao(ref.id);
    avisar((completa ? 'Inscrição enviada! ' : 'Dados salvos. ') + 'Para consultar, use o e-mail para contato e o nome completo da criança.');
  } catch (e) { avisar('Erro ao salvar: ' + (e.code || e.message)); console.error(e); travar(); }
}

// um só botão: parcial enquanto faltar algo; "Enviar" quando estiver tudo preenchido
function travar() {
  F.querySelectorAll('textarea[name$="_descricao"]').forEach(t => {
    t.required = campo(t.name.replace('_descricao', '')).closest('fieldset').querySelector('input[value="Sim"]').checked;
  });
  const email = campo('ins_email_contato');
  $('enviar').disabled = !(email.value.trim() && email.checkValidity() && campo('ins_nome_crianca').value.trim());
  $('enviar').textContent = atual.data ? 'Salvar alterações' : F.checkValidity() ? 'Enviar inscrição' : 'Salvar parcial';
}
F.addEventListener('input', travar);
F.addEventListener('change', travar);

// ----- Máscara de telefone: (99)99999-9999 -----
function mascara(v) {
  const n = v.replace(/\D/g, '').slice(0, 11);
  if (n.length < 3) return n && '(' + n;
  return `(${n.slice(0, 2)})${n.slice(2, 7)}` + (n.length > 7 ? '-' + n.slice(7) : '');
}
['ins_celular_mae', 'ins_celular_pai'].forEach(c => campo(c).addEventListener('input', e => e.target.value = mascara(e.target.value)));

async function abrirInscricao(id) {
  const d = (await db.collection('inscricao').doc(id).get()).data();
  F.querySelectorAll('[name]').forEach(c => {
    if (c.type === 'radio') c.checked = d[c.name] === c.value;
    else c.value = d[c.name] ?? '';
    if (c.name.startsWith('ins_celular')) c.value = mascara(c.value);
  });
  $('filtro').value = ''; filtrar(); $('comum').value = d.ins_igr_id || '';
  liberarEndereco();
  atual = { id, email: d.ins_email_contato, data: d.ins_data_inscricao || null };
  campo('ins_email_contato').readOnly = true;
  $('agora').value = atual.data ? atual.data.toDate().toLocaleString('pt-BR') : 'Ainda não enviada';
  travar();
}

$('consultar').addEventListener('click', async () => {
  const email = $('cEmail').value.trim(), nome = $('cNome').value.trim(), box = $('resultado');
  box.textContent = 'Consultando...';
  try {
    const doc = email && nome ? await db.collection('acesso').doc(await chave(email, nome)).get() : null;
    if (!doc || !doc.exists) { box.textContent = 'Nada encontrado. Confira o e-mail e o nome completo da criança.'; return; }
    const filhos = Object.entries(doc.data().filhos);
    box.replaceChildren();
    if (filhos.length === 1) return abrirInscricao(filhos[0][0]);
    box.append('Escolha a criança:');
    filhos.forEach(([id, nome]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = nome; b.onclick = () => abrirInscricao(id);
      box.append(b);
    });
  } catch (e) { box.textContent = 'Erro ao consultar: ' + (e.code || e.message); console.error(e); }
});

// mantém o e-mail para cadastrar um irmão
$('nova').addEventListener('click', () => {
  const { email } = atual;
  F.reset(); liberarEndereco(); filtrar(); avisar(''); $('cepMsg').textContent = ''; $('resultado').textContent = '';
  atual = { id: null, email, data: null };
  campo('ins_email_contato').readOnly = !!email;
  if (email) campo('ins_email_contato').value = email;
  $('agora').value = new Date().toLocaleString('pt-BR');
  travar();
});

F.addEventListener('submit', e => {
  e.preventDefault();
  const completa = F.checkValidity();
  if (atual.data && !completa) return F.reportValidity(); // já enviada: não pode ficar incompleta
  salvar(completa);
});
$('agora').value = new Date().toLocaleString('pt-BR');

// ----- Modo de teste: abra index.html?teste=1 -----
function preencherTeste() {
  const exemplo = {
    ins_email_contato: 'teste@example.com', ins_nome_crianca: 'Criança Teste da Silva',
    ins_data_nascimento: '2019-03-15', ins_nome_mae: 'Mãe Teste da Silva', ins_nome_pai: 'Pai Teste da Silva',
    ins_celular_mae: '(62)90000-0001', ins_celular_pai: '(62)90000-0002',
    ins_email_mae: 'mae@example.com', ins_email_pai: 'pai@example.com',
    ins_cep: '74003-010', ins_endereco: 'Rua de Teste', ins_numero: '100', ins_quadra_lote: 'Qd. 1 Lt. 2',
    ins_bairro: 'Bairro Teste', ins_cidade: 'Goiânia', ins_complemento: 'Casa'
  };
  Object.entries(exemplo).forEach(([n, v]) => campo(n).value = v);
  F.querySelectorAll('input[type="radio"]').forEach(r => {
    const saude = ['ins_problema_saude', 'ins_acompanhamento', 'ins_medicamento_controlado', 'ins_alergia_medicamento'].includes(r.name);
    r.checked = r.value === (saude ? 'Não' : 'Sim');
  });
  if (igrejas.length) $('comum').value = igrejas[0].id;
  calcularIdade();
  campo('ins_cep').dispatchEvent(new Event('input')); // testa também a consulta do CEP
  travar();
  avisar('MODO DE TESTE: dados fictícios preenchidos.');
}

carregarIgrejas().then(() => { if (new URLSearchParams(location.search).has('teste')) preencherTeste(); });
