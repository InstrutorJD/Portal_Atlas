// =============================================
// PORTAL ATLAS — config.js
// Credenciais públicas do Supabase, carregadas antes de supabase.js.
// A chave "publishable" é feita para ficar no navegador: o acesso aos dados
// é controlado pelas políticas RLS do banco (dados/banco.sql).
// Nunca coloque aqui a chave secreta (service_role / sb_secret_...).
// =============================================
window.VITE_SUPABASE_URL = 'https://cmtszlqotkexoxxhjftk.supabase.co';
window.VITE_SUPABASE_ANON_KEY = 'sb_publishable_6CSIytivWiqL37QXz7lYzQ_rwZom6Vi';

// Domínio dos e-mails gerados no cadastro automático de alunos (aluno.nome@DOMÍNIO).
// O e-mail serve só como login: nenhuma mensagem é enviada para ele.
window.ATLAS_DOMINIO_EMAIL_ALUNOS = 'example.com';
