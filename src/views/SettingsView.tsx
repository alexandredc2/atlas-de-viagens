import { useEffect, useRef, useState } from 'react';
import { Download, Loader2, RotateCcw, Smartphone, Trash2, Upload } from 'lucide-react';
import { useStore } from '../store';
import { importPackage, isDesktop, storage, validateData } from '../api';
import { emptyData, seedData } from '../seed';

export function SettingsView() {
  const { data, replaceData } = useStore();
  const [path, setPath] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    storage.dataPath().then(setPath);
  }, []);

  const exportData = async () => {
    const ok = await storage.exportData(JSON.stringify(data, null, 2));
    if (ok) setMsg('Backup exportado.');
  };

  const exportMobile = async () => {
    const ok = await storage.exportMobile?.(JSON.stringify(data));
    if (ok) setMsg('Pacote gerado. Agora mande o arquivo para o celular.');
  };

  // versão de celular: escolhe o pacote no app Arquivos (iCloud Drive, Downloads…)
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const onPackage = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const { data: parsed, anexos } = await importPackage(await file.text());
      replaceData(parsed);
      setMsg(`Atualizado: ${parsed.trips.length} viagens, ${parsed.places.length} lugares e ${anexos} anexos.`);
    } catch (e) {
      alert('Não foi possível ler o pacote: ' + (e as Error).message);
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const importData = async () => {
    const txt = await storage.importData();
    if (!txt) return;
    try {
      const parsed = validateData(JSON.parse(txt));
      if (!parsed) throw new Error('formato desconhecido');
      if (!confirm(`Importar ${parsed.places.length} lugares e ${parsed.trips.length} viagens? Os dados atuais serão substituídos.`)) return;
      replaceData(parsed);
      setMsg('Dados importados.');
    } catch (e) {
      alert('Arquivo inválido: ' + (e as Error).message);
    }
  };

  return (
    <div className="page narrow-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Configurações</p>
          <h1 className="title">Dados</h1>
        </div>
      </header>

      {!isDesktop && (
        <div className="card settings-card">
          <h3>Atualizar com os dados do computador</h3>
          <p className="muted">
            No computador, vá em Configurações → <strong>Gerar pacote para o celular</strong> e mande o arquivo para cá (iCloud
            Drive, WhatsApp, e-mail…). Depois toque abaixo e escolha o arquivo. Os dados deste aparelho são substituídos.
          </p>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => onPackage(e.target.files?.[0])} />
          <button className="btn primary" disabled={busy} onClick={() => fileInput.current?.click()}>
            {busy ? <Loader2 size={16} className="spin" /> : <Upload size={16} />} {busy ? 'Importando…' : 'Escolher pacote'}
          </button>
          <p className="field-hint">
            O que você mudar no celular fica só no celular; o próximo pacote do computador substitui tudo.
          </p>
        </div>
      )}

      <div className="card settings-card">
        <h3>Onde os dados ficam</h3>
        <p className="muted">
          {isDesktop
            ? 'Tudo é salvo automaticamente neste computador, sem conta e sem internet.'
            : 'Tudo fica guardado neste aparelho, dentro do app. Nada vai para a internet.'}
        </p>
        <code className="path">{path}</code>
      </div>

      {storage.exportMobile && (
        <div className="card settings-card">
          <h3>Levar para o celular</h3>
          <p className="muted">
            Gera um arquivo com as viagens, os lugares e todos os anexos (PDFs e imagens) para abrir no app do iPhone.
          </p>
          <button className="btn primary" onClick={exportMobile}>
            <Smartphone size={16} /> Gerar pacote para o celular
          </button>
        </div>
      )}

      <div className="card settings-card">
        <h3>Backup</h3>
        <p className="muted">Exporte um arquivo .json para guardar ou levar para outro computador.</p>
        <div className="row gap">
          <button className="btn" onClick={exportData}>
            <Download size={16} /> Exportar backup
          </button>
          {isDesktop && (
            <button className="btn" onClick={importData}>
              <Upload size={16} /> Importar backup
            </button>
          )}
        </div>
      </div>

      <div className="card settings-card">
        <h3>Recomeçar</h3>
        <p className="muted">
          Atual: {data.places.length} lugares e {data.trips.length} viagens. Faça um backup antes, porque estas ações não
          têm volta.
        </p>
        <div className="row gap">
          <button
            className="btn"
            onClick={() => confirm('Substituir tudo pelos dados de exemplo?') && replaceData(seedData())}
          >
            <RotateCcw size={16} /> Restaurar exemplo
          </button>
          <button
            className="btn danger-ghost"
            onClick={() => confirm('Apagar TODOS os lugares e viagens?') && replaceData(emptyData())}
          >
            <Trash2 size={16} /> Apagar tudo
          </button>
        </div>
      </div>

      {msg && (
        <div className="toast" onAnimationEnd={() => setMsg(null)}>
          {msg}
        </div>
      )}
    </div>
  );
}
