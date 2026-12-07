import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import axios from 'axios';
import { jwtDecode } from 'jwt-decode';
import {
    FaSave, FaUsers, FaHistory, FaEdit, FaTrash, FaUserSlash,
    FaInfoCircle, FaLock, FaClock, FaChevronDown, FaChevronRight, FaFilter,
    FaSpinner, FaCheckCircle
} from 'react-icons/fa';
import Counter from './Counter';
import usePaquet from './usePaquet';
import PaquetProgress, { PaquetListe } from './PaquetPanel';
import apiPaths from '../config/apiPaths';
import './NoterCopie.css';

const API_BASE_URL = process.env.REACT_APP_API_URL || '';
const STATS_VIDES = { participants: 0, deja: 0, manquantes: 0, mesSaisies: 0 };

// ─── Configuration "Parcours chronométré" (type EG 101 / FETTA) ───────────────
// Temps total = somme des (Arrivée - Départ) des épreuves du circuit
// Note = RECHERCHEV(temps_total, Barème!A:B, 2, VRAI) -> recherche approximative.
// Le barème est identique pour tous les circuits, seule la liste des postes change.

const BAREME_PARCOURS = [
    { seuil: 1 * 3600 + 30 * 60 + 0, note: 20 },
    { seuil: 2 * 3600 + 14 * 60 + 0, note: 19 },
    { seuil: 2 * 3600 + 29 * 60 + 59, note: 18 },
    { seuil: 2 * 3600 + 44 * 60 + 59, note: 17 },
    { seuil: 2 * 3600 + 59 * 60 + 59, note: 16 },
    { seuil: 3 * 3600 + 14 * 60 + 59, note: 15 },
    { seuil: 3 * 3600 + 29 * 60 + 59, note: 14 },
    { seuil: 3 * 3600 + 44 * 60 + 59, note: 13 },
    { seuil: 3 * 3600 + 59 * 60 + 59, note: 12 },
];

const CHECKPOINTS_PARCOURS_ANCIEN = [
    { key: 'rsa', label: 'RSA', arrivee: false, depart: true },
    { key: 'topo', label: 'TOPO', arrivee: true, depart: true },
    { key: 'tel', label: 'TEL', arrivee: true, depart: true },
    { key: 'eit', label: 'EIT', arrivee: true, depart: true },
    { key: 'secourisme', label: 'SECOURISME', arrivee: true, depart: true },
    { key: 'tir', label: 'TIR', arrivee: true, depart: true },
    { key: 'os', label: 'OS', arrivee: true, depart: false },
];

const CHECKPOINTS_PARCOURS_NOUVEAU = [
    { key: '8km', label: '8 KMS', arrivee: true, depart: true, arriveeChainee: false },
    { key: 'rsa', label: 'RSA', arrivee: true, depart: true },
    { key: 'telecom', label: 'TELECOM', arrivee: true, depart: true },
    { key: 'topo', label: 'TOPO', arrivee: true, depart: true },
    { key: 'combat', label: 'COMBAT', arrivee: true, depart: true },
    { key: 'secourisme', label: 'SECOURISME', arrivee: true, depart: true },
    { key: 'arm', label: 'ARM', arrivee: true, depart: true },
    { key: 'tir', label: 'TIR', arrivee: true, depart: true },
    { key: 'os', label: 'OS', arrivee: true, depart: false },
];

const CHECKPOINTS_PARCOURS_RATTRAPAGE = [
    { key: 'vatambe', label: 'VATAMBE', arrivee: false, depart: true },
    { key: 'ankofa', label: 'ANKOFA', arrivee: true, depart: true },
    { key: 'ankorombe', label: 'ANKOROMBE', arrivee: true, depart: true, arriveeChainee: false },
];

// Tous les champs saisissables (affichage + vérification chronologique)
const construireChampsTous = (checkpoints) => checkpoints.reduce((champs, cp) => {
    if (cp.arrivee) champs.push(`${cp.key}_arrivee`);
    if (cp.depart) champs.push(`${cp.key}_depart`);
    return champs;
}, []);

// Champs utilisés dans le CALCUL de la durée (l'arrivée d'un poste `arriveeChainee: false` est exclue)
const construireChampsOrdonnes = (checkpoints) => checkpoints.reduce((champs, cp) => {
    if (cp.arrivee && cp.arriveeChainee !== false) champs.push(`${cp.key}_arrivee`);
    if (cp.depart) champs.push(`${cp.key}_depart`);
    return champs;
}, []);

const VERSIONS_PARCOURS = {
    nouveau: {
        id: 'nouveau',
        label: 'Nouveau circuit',
        description: 'Fiche en vigueur à partir d\'aujourd\'hui (8 KMS, RSA, TELECOM, TOPO, COMBAT, SECOURISME, ARM, TIR, OS)',
        checkpoints: CHECKPOINTS_PARCOURS_NOUVEAU,
        bareme: BAREME_PARCOURS,
        champsTous: construireChampsTous(CHECKPOINTS_PARCOURS_NOUVEAU),
        champsOrdonnes: construireChampsOrdonnes(CHECKPOINTS_PARCOURS_NOUVEAU),
    },
    ancien: {
        id: 'ancien',
        label: 'Ancien circuit',
        description: 'Pour les fiches papier déjà remplies avant le changement (RSA, TOPO, TEL, EIT, SECOURISME, TIR, OS)',
        checkpoints: CHECKPOINTS_PARCOURS_ANCIEN,
        bareme: BAREME_PARCOURS,
        champsTous: construireChampsTous(CHECKPOINTS_PARCOURS_ANCIEN),
        champsOrdonnes: construireChampsOrdonnes(CHECKPOINTS_PARCOURS_ANCIEN),
    },
    rattrapage: {
        id: 'rattrapage',
        label: 'Rattrapage',
        description: 'Circuit de rattrapage (VATAMBE, ANKOFA, ANKOROMBE)',
        checkpoints: CHECKPOINTS_PARCOURS_RATTRAPAGE,
        bareme: BAREME_PARCOURS,
        champsTous: construireChampsTous(CHECKPOINTS_PARCOURS_RATTRAPAGE),
        champsOrdonnes: construireChampsOrdonnes(CHECKPOINTS_PARCOURS_RATTRAPAGE),
    },
};

// Toute matière dont le nom commence par "PG" déclenche le mode "Parcours chronométré"
const MATIERE_PARCOURS_NOM = 'PG';

const timeToSeconds = (hhmm) => {
    if (!hhmm) return null;
    const [h, m] = hhmm.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 3600 + m * 60;
};

// Chaque heure doit être strictement postérieure à la précédente
const champsInvalides = (temps, champsTous) => {
    const invalides = new Set();
    for (let i = 1; i < champsTous.length; i++) {
        const champPrecedent = champsTous[i - 1];
        const champActuel = champsTous[i];
        const tPrec = timeToSeconds(temps[champPrecedent]);
        const tActuel = timeToSeconds(temps[champActuel]);
        if (tPrec !== null && tActuel !== null && tActuel <= tPrec) {
            invalides.add(champPrecedent);
            invalides.add(champActuel);
        }
    }
    return invalides;
};

const calculerDureeTotale = (temps, champsOrdonnes) => {
    const valeurs = champsOrdonnes.map(id => timeToSeconds(temps[id]));
    if (valeurs.some(v => v === null)) return null;
    let total = 0;
    for (let i = 0; i < valeurs.length; i += 2) {
        const duree = valeurs[i + 1] - valeurs[i];
        if (duree <= 0) return null;
        total += duree;
    }
    return total;
};

const noteDepuisBareme = (totalSecondes, bareme) => {
    if (totalSecondes === null) return null;
    let note = null;
    for (const { seuil, note: n } of bareme) {
        if (seuil <= totalSecondes) note = n;
        else break;
    }
    return note === null ? 20 : note;
};

const formatDuree = (secondes) => {
    if (secondes === null) return '--h--m--s';
    const h = Math.floor(secondes / 3600);
    const m = Math.floor((secondes % 3600) / 60);
    const s = Math.floor(secondes % 60);
    return `${h}h${String(m).padStart(2, '0')}m${String(s).padStart(2, '0')}s`;
};

// ─── Formulaire "Parcours chronométré" (SAISIE) ────────────────────────────────
const ParcoursChronoForm = ({ onNoteCalculee, resetSignal }) => {
    const [versionId, setVersionId] = useState('nouveau');
    const [temps, setTemps] = useState({});
    const inputRefs = useRef({});

    const version = VERSIONS_PARCOURS[versionId];

    const invalides = useMemo(() => champsInvalides(temps, version.champsTous), [temps, version]);
    const hasErrors = invalides.size > 0;
    const duree = useMemo(
        () => (hasErrors ? null : calculerDureeTotale(temps, version.champsOrdonnes)),
        [temps, hasErrors, version]
    );
    const note = useMemo(() => noteDepuisBareme(duree, version.bareme), [duree, version]);

    const notifierParent = (nouveauxTemps, versionActuelle) => {
        const inv = champsInvalides(nouveauxTemps, versionActuelle.champsTous);
        const d = inv.size > 0 ? null : calculerDureeTotale(nouveauxTemps, versionActuelle.champsOrdonnes);
        const n = noteDepuisBareme(d, versionActuelle.bareme);
        onNoteCalculee(n !== null ? String(n) : '', d, versionActuelle.id, nouveauxTemps);
    };

    useEffect(() => {
        setTemps({});
        onNoteCalculee('', null, versionId, {});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resetSignal]);

    const handleChangeVersion = (nouvelleVersionId) => {
        setVersionId(nouvelleVersionId);
        setTemps({});
        onNoteCalculee('', null, nouvelleVersionId, {});
    };

    const handleChange = (champId, value) => {
        setTemps(prev => {
            const next = { ...prev, [champId]: value };
            notifierParent(next, version);
            return next;
        });
    };

    const handleKeyDown = (champId, e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const index = version.champsTous.indexOf(champId);
            const suivantId = version.champsTous[index + 1];
            if (suivantId && inputRefs.current[suivantId]) {
                inputRefs.current[suivantId].focus();
            }
        }
    };

    return (
        <div className="parcours-chrono-box">
            <div className="parcours-version-selector">
                {Object.values(VERSIONS_PARCOURS).map(v => (
                    <button
                        type="button"
                        key={v.id}
                        className={`version-btn ${versionId === v.id ? 'active' : ''}`}
                        onClick={() => handleChangeVersion(v.id)}
                        title={v.description}
                    >
                        {v.label}
                    </button>
                ))}
            </div>
            <p className="parcours-version-desc"><FaInfoCircle /> {version.description}</p>
            <table className="parcours-table">
                <thead>
                    <tr><th>Poste</th><th>Arrivée</th><th>Départ</th></tr>
                </thead>
                <tbody>
                    {version.checkpoints.map(cp => (
                        <tr key={cp.key}>
                            <td>{cp.label}</td>
                            <td>
                                {cp.arrivee ? (
                                    <input
                                        type="time"
                                        className={invalides.has(`${cp.key}_arrivee`) ? 'invalid' : ''}
                                        ref={el => { inputRefs.current[`${cp.key}_arrivee`] = el; }}
                                        value={temps[`${cp.key}_arrivee`] || ''}
                                        onChange={e => handleChange(`${cp.key}_arrivee`, e.target.value)}
                                        onKeyDown={e => handleKeyDown(`${cp.key}_arrivee`, e)}
                                    />
                                ) : <span className="champ-absent">—</span>}
                            </td>
                            <td>
                                {cp.depart ? (
                                    <input
                                        type="time"
                                        className={invalides.has(`${cp.key}_depart`) ? 'invalid' : ''}
                                        ref={el => { inputRefs.current[`${cp.key}_depart`] = el; }}
                                        value={temps[`${cp.key}_depart`] || ''}
                                        onChange={e => handleChange(`${cp.key}_depart`, e.target.value)}
                                        onKeyDown={e => handleKeyDown(`${cp.key}_depart`, e)}
                                    />
                                ) : <span className="champ-absent">—</span>}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {hasErrors && (
                <div className="parcours-erreur">
                    ⚠ Chaque heure doit être strictement postérieure à la précédente (le parcours ne dépasse pas 24h).
                </div>
            )}
            <div className="parcours-result">
                <span>Temps total : <strong>{formatDuree(duree)}</strong></span>
                <span>Note calculée : <strong>{note !== null ? `${note} / 20` : '-'}</strong></span>
            </div>
        </div>
    );
};

const ParcoursDetailsView = ({ detailsParcours, versionId, note }) => {
    const version = VERSIONS_PARCOURS[versionId] || VERSIONS_PARCOURS.nouveau;

    const detailsObj = useMemo(() => {
        if (!detailsParcours) return null;
        if (typeof detailsParcours === 'string') {
            try { return JSON.parse(detailsParcours); } catch { return null; }
        }
        return detailsParcours;
    }, [detailsParcours]);

    const aDesHeures = detailsObj && Object.keys(detailsObj).length > 0;

    const duree = useMemo(() => {
        if (!aDesHeures) return null;
        return calculerDureeTotale(detailsObj, version.champsOrdonnes);
    }, [detailsObj, version, aDesHeures]);

    if (!aDesHeures) {
        return <p style={{ color: '#718096' }}>Aucune heure enregistrée pour cette note.</p>;
    }

    return (
        <div className="parcours-chrono-box">
            <p className="parcours-version-desc"><FaInfoCircle /> {version.label} — {version.description}</p>
            <table className="parcours-table">
                <thead>
                    <tr><th>Poste</th><th>Arrivée</th><th>Départ</th></tr>
                </thead>
                <tbody>
                    {version.checkpoints.map(cp => (
                        <tr key={cp.key}>
                            <td>{cp.label}</td>
                            <td>{cp.arrivee ? (detailsObj[`${cp.key}_arrivee`] || '—') : <span className="champ-absent">—</span>}</td>
                            <td>{cp.depart ? (detailsObj[`${cp.key}_depart`] || '—') : <span className="champ-absent">—</span>}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <div className="parcours-result">
                <span>Temps total : <strong>{formatDuree(duree)}</strong></span>
                <span>Note enregistrée : <strong>{note} / 20</strong></span>
            </div>
        </div>
    );
};

// ─── Modals ───────────────────────────────────────────────────────────────────

const ModificationModal = ({ entry, onClose, onSave }) => {
    const [nouvelleNote, setNouvelleNote] = useState(entry.note || '');
    const [raison, setRaison] = useState('');

    const handleSave = () => {
        const noteNum = parseFloat(nouvelleNote);
        if (isNaN(noteNum) || noteNum < 0 || noteNum > 20) {
            alert("Veuillez entrer une note valide entre 0 et 20.");
            return;
        }
        if (!raison.trim()) {
            alert("Veuillez fournir une raison pour la modification.");
            return;
        }
        const motif = `Modification de la note de ${entry.prenom} ${entry.nom} (N° Inc ${entry.numero_incorporation}). Ancienne note : ${entry.note}. Nouvelle note : ${nouvelleNote}. Raison : ${raison}`;
        onSave(entry.copie_id, nouvelleNote, motif);
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-content" onClick={e => e.stopPropagation()}>
                <div className="modal-header">
                    <h3>Modifier la note de {entry.prenom} {entry.nom}</h3>
                    <button className="close-button" onClick={onClose}>&times;</button>
                </div>
                <div className="modal-body">
                    <div className="form-group"><label>Matière</label><input type="text" value={entry.nom_matiere} disabled /></div>
                    <div className="form-group"><label>Ancienne Note</label><input type="text" value={entry.note} disabled /></div>
                    <div className="form-group">
                        <label>Nouvelle Note</label>
                        <input type="number" min="0" max="20" step="0.01" value={nouvelleNote}
                            onChange={(e) => setNouvelleNote(e.target.value)}
                            placeholder="Note entre 0 et 20" autoFocus />
                    </div>
                    <div className="form-group">
                        <label>Raison de la modification</label>
                        <textarea rows="3" placeholder="Expliquez pourquoi la note est modifiée..."
                            value={raison} onChange={(e) => setRaison(e.target.value)} />
                    </div>
                </div>
                <div className="modal-actions">
                    <button className="btn btn-primary" onClick={handleSave}>Enregistrer la Modification</button>
                    <button className="btn btn-secondary" onClick={onClose}>Annuler</button>
                </div>
            </div>
        </div>
    );
};

const ParcoursDetailsModal = ({ saisie, onClose }) => {
    if (!saisie) return null;
    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-content" onClick={e => e.stopPropagation()}>
                <div className="modal-header">
                    <h3>Heures — {saisie.prenom} {saisie.nom}</h3>
                    <button className="close-button" onClick={onClose}>&times;</button>
                </div>
                <div className="modal-body">
                    <ParcoursDetailsView
                        detailsParcours={saisie.details_parcours}
                        versionId={saisie.parcours_version}
                        note={saisie.note}
                    />
                </div>
                <div className="modal-actions">
                    <button className="btn btn-secondary" onClick={onClose}>Fermer</button>
                </div>
            </div>
        </div>
    );
};

// ─── Vue complète groupée par Escadron / Peloton (consultation) ──────────────
const HistoriqueCompletModal = ({ isOpen, onClose, promotionsList, getAuthHeaders, onEdit, isAdmin }) => {
    const [promotion, setPromotion] = useState('');
    const [examTypesLocal, setExamTypesLocal] = useState([]);
    const [typeExamen, setTypeExamen] = useState('');
    const [matieresLocal, setMatieresLocal] = useState([]);
    const [matiereId, setMatiereId] = useState('');
    const [isLoadingListes, setIsLoadingListes] = useState(false);
    const [groupedData, setGroupedData] = useState(null);
    const [isLoadingData, setIsLoadingData] = useState(false);
    const [erreur, setErreur] = useState('');
    const [pelotonsOuverts, setPelotonsOuverts] = useState({});
    const [saisieDetails, setSaisieDetails] = useState(null);

    useEffect(() => {
        if (!isOpen) return;
        const fetchExamens = async () => {
            setTypeExamen('');
            setMatiereId('');
            setMatieresLocal([]);
            if (!promotion) { setExamTypesLocal([]); return; }
            setIsLoadingListes(true);
            try {
                const res = await axios.get(`${API_BASE_URL}/api/examens?promotion=${promotion}`, getAuthHeaders());
                setExamTypesLocal(res.data);
            } catch (err) {
                setExamTypesLocal([]);
            } finally {
                setIsLoadingListes(false);
            }
        };
        fetchExamens();
    }, [promotion, isOpen, getAuthHeaders]);

    useEffect(() => {
        if (!isOpen) return;
        const fetchMatieres = async () => {
            setMatiereId('');
            if (!typeExamen || !promotion) { setMatieresLocal([]); return; }
            setIsLoadingListes(true);
            try {
                const res = await axios.get(
                    `${API_BASE_URL}/api/matieres-par-examen?typeExamen=${typeExamen}&promotion=${promotion}`,
                    getAuthHeaders()
                );
                setMatieresLocal(res.data);
            } catch (err) {
                setMatieresLocal([]);
            } finally {
                setIsLoadingListes(false);
            }
        };
        fetchMatieres();
    }, [typeExamen, promotion, isOpen, getAuthHeaders]);

    useEffect(() => {
        if (!isOpen) {
            setPromotion('');
            setTypeExamen('');
            setMatiereId('');
            setGroupedData(null);
            setErreur('');
            setPelotonsOuverts({});
        }
    }, [isOpen]);

    const handleCharger = async () => {
        if (!typeExamen || !matiereId) {
            setErreur("Sélectionnez au moins l'examen et la matière.");
            return;
        }
        setErreur('');
        setIsLoadingData(true);
        setGroupedData(null);
        try {
            const res = await axios.get(`${API_BASE_URL}/api/copies/vue-saisies-groupees`, {
                params: { promotion, typeExamen, matiereId },
                ...getAuthHeaders()
            });
            setGroupedData(res.data);
            const ouverts = {};
            Object.entries(res.data).forEach(([esc, pelotons]) => {
                Object.keys(pelotons).forEach(pon => { ouverts[`${esc}-${pon}`] = true; });
            });
            setPelotonsOuverts(ouverts);
        } catch (err) {
            setErreur(err.response?.data?.message || "Erreur de chargement.");
        } finally {
            setIsLoadingData(false);
        }
    };

    const togglePeloton = (key) => setPelotonsOuverts(prev => ({ ...prev, [key]: !prev[key] }));

    const handleDelete = async (copieId, nomEleve) => {
        if (!window.confirm(`Supprimer la note de ${nomEleve} ?`)) return;
        try {
            await axios.delete(`${API_BASE_URL}/api/resultats/${copieId}`, getAuthHeaders());
            await handleCharger();
        } catch (err) {
            alert(err.response?.data?.message || "Erreur lors de la suppression.");
        }
    };

    const nomMatiereSelectionnee = matieresLocal.find(m => m.id === parseInt(matiereId))?.nom_matiere || '';

    if (!isOpen) return null;

    return (
        <>
            <div className="modal-overlay" onClick={onClose}>
                <div className="modal-content large" onClick={e => e.stopPropagation()}>
                    <div className="modal-header">
                        <h3><FaFilter /> Toutes les saisies — par Escadron / Peloton</h3>
                        <button className="close-button" onClick={onClose}>&times;</button>
                    </div>
                    <div className="modal-body">
                        <div className="filtres-historique">
                            <div className="form-group">
                                <label>Promotion</label>
                                <select value={promotion} onChange={e => setPromotion(e.target.value)}>
                                    <option value="">-- Toutes --</option>
                                    {promotionsList.map(p => <option key={p} value={p}>{p}</option>)}
                                </select>
                            </div>
                            <div className="form-group">
                                <label>Examen</label>
                                <select value={typeExamen} onChange={e => setTypeExamen(e.target.value)} disabled={!promotion || isLoadingListes}>
                                    <option value="">-- Choisir --</option>
                                    {examTypesLocal.map(ex => <option key={ex.id} value={ex.nom_modele}>{ex.nom_modele}</option>)}
                                </select>
                            </div>
                            <div className="form-group">
                                <label>Matière</label>
                                <select value={matiereId} onChange={e => setMatiereId(e.target.value)} disabled={!typeExamen || isLoadingListes}>
                                    <option value="">-- Choisir --</option>
                                    {matieresLocal.map(m => <option key={m.id} value={m.id}>{m.nom_matiere}</option>)}
                                </select>
                            </div>
                            <button className="btn btn-primary" onClick={handleCharger} disabled={!typeExamen || !matiereId || isLoadingData}>
                                {isLoadingData ? 'Chargement...' : 'Afficher'}
                            </button>
                        </div>

                        {erreur && <div className="alert alert-danger">{erreur}</div>}

                        {groupedData && (
                            <div className="groupes-container">
                                {Object.keys(groupedData).length === 0 && <p>Aucun élève trouvé pour ces critères.</p>}
                                {Object.entries(groupedData)
                                    .sort(([a], [b]) => a.localeCompare(b, 'fr', { numeric: true }))
                                    .map(([escadron, pelotons]) => (
                                        <div key={escadron} className="escadron-block">
                                            <h4 className="escadron-title">Escadron {escadron}</h4>
                                            {Object.entries(pelotons)
                                                .sort(([a], [b]) => a.localeCompare(b, 'fr', { numeric: true }))
                                                .map(([peloton, eleves]) => {
                                                    const key = `${escadron}-${peloton}`;
                                                    const avecNote = eleves.filter(e => e.a_une_note).length;
                                                    const sansNote = eleves.length - avecNote;
                                                    const estOuvert = pelotonsOuverts[key];
                                                    return (
                                                        <div key={key} className="peloton-block">
                                                            <div className="peloton-header" onClick={() => togglePeloton(key)}>
                                                                {estOuvert ? <FaChevronDown /> : <FaChevronRight />}
                                                                <span>Peloton {peloton}</span>
                                                                <span className="peloton-counts">
                                                                    <span className="count-ok">{avecNote} noté(s)</span>
                                                                    {sansNote > 0 && <span className="count-manque">{sansNote} manquant(s)</span>}
                                                                </span>
                                                            </div>
                                                            {estOuvert && (
                                                                <table className="results-table peloton-table">
                                                                    <thead>
                                                                        <tr>
                                                                            <th>N° Incorp</th>
                                                                            <th>Élève</th>
                                                                            <th>Note</th>
                                                                            <th>Saisie par</th>
                                                                            <th>Action</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {eleves.map(e => (
                                                                            <tr key={e.eleve_id} className={!e.a_une_note ? 'ligne-manquante' : ''}>
                                                                                <td>{e.numero_incorporation}</td>
                                                                                <td>{e.nom} {e.prenom}</td>
                                                                                <td>
                                                                                    {e.a_une_note
                                                                                        ? <strong>{e.note} / 20</strong>
                                                                                        : <span className="badge-manquant"><FaUserSlash /> Sans note</span>}
                                                                                </td>
                                                                                <td>{e.saisie_par || '-'}</td>
                                                                                <td style={{ display: 'flex', gap: '8px' }}>
                                                                                    {e.details_parcours && (
                                                                                        <button className="btn-icon" onClick={() => setSaisieDetails(e)} title="Voir les heures">
                                                                                            <FaClock />
                                                                                        </button>
                                                                                    )}
                                                                                    {e.a_une_note && e.saisie_par_moi && (
                                                                                        <button
                                                                                            className="btn-icon btn-edit"
                                                                                            onClick={() => onEdit({
                                                                                                copie_id: e.copie_id,
                                                                                                note: e.note,
                                                                                                nom_matiere: nomMatiereSelectionnee,
                                                                                                prenom: e.prenom,
                                                                                                nom: e.nom,
                                                                                                numero_incorporation: e.numero_incorporation
                                                                                            })}
                                                                                            title="Modifier cette note"
                                                                                        >
                                                                                            <FaEdit />
                                                                                        </button>
                                                                                    )}
                                                                                    {isAdmin && e.a_une_note && (
                                                                                        <button
                                                                                            className="btn-icon btn-delete"
                                                                                            onClick={() => handleDelete(e.copie_id, `${e.prenom} ${e.nom}`)}
                                                                                            title="Supprimer cette note (admin)"
                                                                                        >
                                                                                            <FaTrash />
                                                                                        </button>
                                                                                    )}
                                                                                </td>
                                                                            </tr>
                                                                        ))}
                                                                    </tbody>
                                                                </table>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                        </div>
                                    ))}
                            </div>
                        )}
                    </div>
                    <div className="modal-actions">
                        <button className="btn btn-secondary" onClick={onClose}>Fermer</button>
                    </div>
                </div>
            </div>

            {saisieDetails && <ParcoursDetailsModal saisie={saisieDetails} onClose={() => setSaisieDetails(null)} />}
        </>
    );
};

// ─── Composant principal ──────────────────────────────────────────────────────

const SaisieDirecte = () => {
    // Données de référence
    const [matieres, setMatieres] = useState([]);
    const [promotionsList, setPromotionsList] = useState([]);
    const [assignment, setAssignment] = useState(null);
    const [userRole, setUserRole] = useState(null);

    // Sélecteurs cascadés (mode libre)
    const [selectedPromotion, setSelectedPromotion] = useState('');
    const [filteredExamens, setFilteredExamens] = useState([]);
    const [filteredMatieres, setFilteredMatieres] = useState([]);
    const [selectedExamen, setSelectedExamen] = useState('');
    const [selectedMatiereId, setSelectedMatiereId] = useState('');
    const [loadingExam, setLoadingExam] = useState(false);
    const [loadingMat, setLoadingMat] = useState(false);

    // Recherche élève + note
    const [rechercheEleve, setRechercheEleve] = useState('');
    const [elevesTrouves, setElevesTrouves] = useState([]);
    const [selectedEleve, setSelectedEleve] = useState(null);
    const [isSearchFocused, setIsSearchFocused] = useState(false);
    const [note, setNote] = useState('');
    const [parcoursResetSignal, setParcoursResetSignal] = useState(0);
    const [parcoursInfo, setParcoursInfo] = useState({ duree: null, version: 'nouveau', temps: {} });

    // Divers
    const [message, setMessage] = useState('');
    const [isError, setIsError] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [stats, setStats] = useState(STATS_VIDES);
    const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
    const [editingEntry, setEditingEntry] = useState(null);
    const [isMilestoneModalOpen, setIsMilestoneModalOpen] = useState(false);
    const [milestoneCount, setMilestoneCount] = useState(0);

    const noteInputRef = useRef(null);
    const rechercheEleveInputRef = useRef(null);

    // ── Paquet / liste d'attente ─────────────────────────────────────────────
    const paquetCtl = usePaquet('directe');
    const paquet = paquetCtl.paquet;

    const promotionCtx = assignment ? (assignment.promotion || '') : selectedPromotion;
    const populationCtx = assignment ? (assignment.population || '') : '';
    const contexteOk = !!paquet
        && String(paquet.matiere_id) === String(selectedMatiereId)
        && paquet.type_examen === selectedExamen;
    const paquetPret = contexteOk && !paquetCtl.complet;

    const getAuthHeaders = useCallback(() => ({
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    }), []);

    const getPopulationLabel = (pop) => {
        switch (pop) {
            case 'actif': return 'LISTE ORIGINALE (Actifs)';
            case 'conseil': return 'LISTE CONSEIL (Ajournés/Redoublants)';
            default: return 'TOUTE LA PROMOTION (Mixte)';
        }
    };

    // ── Matière en cours : parcours chronométré ? ────────────────────────────
    const matiereList = assignment ? matieres : filteredMatieres;
    const isMatiereParcours = useMemo(() => {
        const m = matiereList.find(x => String(x.id) === String(selectedMatiereId))
            || matieres.find(x => String(x.id) === String(selectedMatiereId));
        const nom = (m?.nom_matiere || assignment?.matiereNom || '').trim().toUpperCase();
        return nom.startsWith(MATIERE_PARCOURS_NOM);
    }, [selectedMatiereId, matiereList, matieres, assignment]);

    // ── Compteurs promotion / examen / matière / utilisateur ─────────────────
    const fetchStats = useCallback(async () => {
        if (!selectedMatiereId || !selectedExamen) { setStats(STATS_VIDES); return null; }
        try {
            const res = await axios.get(`${API_BASE_URL}/api/stats/saisie-contexte`, {
                ...getAuthHeaders(),
                params: {
                    type: 'directe',
                    promotion: promotionCtx,
                    typeExamen: selectedExamen,
                    matiereId: selectedMatiereId,
                    population: populationCtx
                }
            });
            setStats(res.data);
            return res.data;
        } catch (error) { console.error(error); return null; }
    }, [selectedMatiereId, selectedExamen, promotionCtx, populationCtx, getAuthHeaders]);

    useEffect(() => { fetchStats(); }, [fetchStats]);

    // ── Chargement initial ────────────────────────────────────────────────────
    useEffect(() => {
        const fetchInitialData = async () => {
            try {
                const token = localStorage.getItem('token');
                if (!token) return;
                const decoded = jwtDecode(token);
                setUserRole(decoded.role);

                const [resMatieres, resPromotions] = await Promise.all([
                    axios.get(`${API_BASE_URL}/api/matieres`, getAuthHeaders()),
                    axios.get(`${API_BASE_URL}/api/promotions`, getAuthHeaders())
                ]);
                setMatieres(resMatieres.data);
                const promoList = resPromotions.data || [];
                setPromotionsList(promoList);

                if (decoded.assigned_matiere_id) {
                    const matiereObj = resMatieres.data.find(m => m.id === decoded.assigned_matiere_id);
                    setAssignment({
                        matiereNom: matiereObj ? matiereObj.nom_matiere : 'Inconnue',
                        examen: decoded.assigned_type_examen,
                        promotion: decoded.assigned_promotion,
                        population: decoded.assigned_population || 'all'
                    });
                    setSelectedMatiereId(decoded.assigned_matiere_id);
                    setSelectedExamen(decoded.assigned_type_examen);
                    setSelectedPromotion(decoded.assigned_promotion || '');
                } else if (promoList.length > 0) {
                    setSelectedPromotion(promoList[0]);
                }
            } catch (error) { console.error(error); }
        };
        fetchInitialData();
    }, [getAuthHeaders]);

    // ── Examens selon la promotion (mode libre) ───────────────────────────────
    useEffect(() => {
        if (assignment) return;
        if (!selectedPromotion) {
            setFilteredExamens([]);
            setSelectedExamen('');
            setSelectedMatiereId('');
            setFilteredMatieres([]);
            return;
        }
        setLoadingExam(true);
        axios.get(`${API_BASE_URL}/api/examens?promotion=${selectedPromotion}`, getAuthHeaders())
            .then(res => {
                setFilteredExamens(res.data);
                setSelectedExamen(prev => {
                    const exists = res.data.find(e => e.nom_modele === prev);
                    if (!exists) { setSelectedMatiereId(''); setFilteredMatieres([]); return ''; }
                    return prev;
                });
            })
            .catch(() => { setFilteredExamens([]); setSelectedExamen(''); })
            .finally(() => setLoadingExam(false));
    }, [selectedPromotion, assignment, getAuthHeaders]);

    // ── Matières selon l'examen + promotion (mode libre) ──────────────────────
    useEffect(() => {
        if (assignment) return;
        if (!selectedExamen || !selectedPromotion) {
            setFilteredMatieres([]);
            setSelectedMatiereId('');
            return;
        }
        setLoadingMat(true);
        axios.get(
            `${API_BASE_URL}/api/matieres-par-examen?typeExamen=${selectedExamen}&promotion=${selectedPromotion}`,
            getAuthHeaders()
        )
            .then(res => {
                setFilteredMatieres(res.data);
                setSelectedMatiereId(prev => {
                    if (!prev) return prev;
                    const exists = res.data.find(m => String(m.id) === String(prev));
                    return exists ? prev : '';
                });
            })
            .catch(() => { setFilteredMatieres([]); setSelectedMatiereId(''); })
            .finally(() => setLoadingMat(false));
    }, [selectedExamen, selectedPromotion, assignment, getAuthHeaders]);

    // ── Restauration du contexte d'un paquet en cours (après rafraîchissement) ──
    useEffect(() => {
        const p = paquetCtl.paquet;
        if (!p || assignment || matieres.length === 0) return;
        if (selectedPromotion !== p.promotion) { setSelectedPromotion(p.promotion); return; }
        if (selectedExamen !== p.type_examen) { setSelectedExamen(p.type_examen); return; }
        if (String(selectedMatiereId) !== String(p.matiere_id)) setSelectedMatiereId(String(p.matiere_id));
    }, [paquetCtl.paquet, assignment, matieres, selectedPromotion, selectedExamen, selectedMatiereId]);

    // ── Recherche élève ───────────────────────────────────────────────────────
    const formatNomEleve = useCallback((eleve) => {
        if (!eleve) return '';
        return `${eleve.numero_incorporation || 'N/A'}-${eleve.nom ? eleve.nom.toUpperCase() : ''} ${eleve.prenom || ''} (${eleve.escadron || '?'}/${eleve.peloton || '?'})`;
    }, []);

    const handleSelectEleve = useCallback((eleve) => {
        setSelectedEleve(eleve);
        setRechercheEleve(formatNomEleve(eleve));
        setElevesTrouves([]);
        setIsSearchFocused(false);
        setTimeout(() => noteInputRef.current?.focus(), 0);
    }, [formatNomEleve]);

    useEffect(() => {
        const chercher = async () => {
            if (rechercheEleve.trim() === '' || (selectedEleve && formatNomEleve(selectedEleve) === rechercheEleve)) {
                setElevesTrouves([]);
                return;
            }
            try {
                let url = `${API_BASE_URL}${apiPaths.eleves.recherche}?q=${encodeURIComponent(rechercheEleve)}`;
                const promo = assignment?.promotion || selectedPromotion;
                const pop = assignment?.population;
                if (promo) url += `&promotion=${encodeURIComponent(promo)}`;
                if (pop) url += `&population=${encodeURIComponent(pop)}`;
                const res = await axios.get(url, getAuthHeaders());
                setElevesTrouves(res.data);
            } catch (error) { console.error(error); }
        };
        const debounce = setTimeout(chercher, 300);
        return () => clearTimeout(debounce);
    }, [rechercheEleve, selectedEleve, formatNomEleve, getAuthHeaders, assignment, selectedPromotion]);

    // ── Remise à zéro de la saisie en cours ──────────────────────────────────
    const resetSaisie = useCallback(() => {
        setNote('');
        setSelectedEleve(null);
        setRechercheEleve('');
        setElevesTrouves([]);
        setParcoursResetSignal(s => s + 1);
    }, []);

    const handleMatiereChange = (e) => {
        setSelectedMatiereId(e.target.value);
        resetSaisie();
        setMessage('');
    };

    // ── Ajout à la liste d'attente du paquet ─────────────────────────────────
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!paquetPret || !selectedEleve || note === '') return;
        const noteNum = parseFloat(note);
        if (isNaN(noteNum) || noteNum < 0 || noteNum > 20) {
            setMessage('Note invalide (0 à 20).');
            setIsError(true);
            return;
        }

        setIsSubmitting(true);
        setMessage('');
        const avant = stats.mesSaisies;

        const payload = { eleve_id: selectedEleve.id, note: noteNum };
        if (isMatiereParcours && Object.keys(parcoursInfo.temps || {}).length > 0) {
            payload.details_parcours = parcoursInfo.temps;
            payload.parcours_version = parcoursInfo.version;
        }

        try {
            await paquetCtl.ajouterLigne(payload);
            setMessage(`Note de ${selectedEleve.nom} ${selectedEleve.prenom || ''} ajoutée à votre liste d'attente.`);
            setIsError(false);
            resetSaisie();
            rechercheEleveInputRef.current?.focus();
            const apres = await fetchStats();
            if (apres && apres.mesSaisies > avant && apres.mesSaisies % 100 === 0) {
                setMilestoneCount(apres.mesSaisies);
                setIsMilestoneModalOpen(true);
            }
        } catch (error) {
            setMessage(error.response?.data?.message || 'Erreur');
            setIsError(true);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveModification = (copieId, nouvelleNote, motif) => {
        axios.put(`${API_BASE_URL}/api/resultats/${copieId}`, { nouvelle_note: nouvelleNote, motif }, getAuthHeaders())
            .then(() => { setEditingEntry(null); fetchStats(); })
            .catch(error => alert(error.response?.data?.message || "Erreur."));
    };

    // ── Render ────────────────────────────────────────────────────────────────
    return (
        <div className="noter-copie-container">
            <HistoriqueCompletModal
                isOpen={isHistoryModalOpen}
                onClose={() => setIsHistoryModalOpen(false)}
                promotionsList={promotionsList}
                getAuthHeaders={getAuthHeaders}
                onEdit={setEditingEntry}
                isAdmin={userRole === 'admin'}
            />
            {editingEntry && (
                <ModificationModal
                    entry={editingEntry}
                    onClose={() => setEditingEntry(null)}
                    onSave={handleSaveModification}
                />
            )}

            {/* ── Compteurs ── */}
            <div className="compteurs-grid">
                <div className="stat-box large">
                    <span className="stat-label">Notes Restantes</span>
                    <Counter value={stats.manquantes} places={[1000, 100, 10, 1]} fontSize={56} />
                </div>
                <div className="stat-box">
                    <span className="stat-label">Notes Déjà Saisies</span>
                    <Counter value={stats.deja} places={[1000, 100, 10, 1]} fontSize={48} />
                </div>
                <div className="stat-box vos-saisies-box">
                    <span className="stat-label">Vos Saisies (Examen)</span>
                    <Counter value={stats.mesSaisies} places={[1000, 100, 10, 1]} fontSize={48} />
                </div>
            </div>

            {/* ── Comptage de paquet ── */}
            <PaquetProgress
                type="directe"
                paquetCtl={paquetCtl}
                contexte={{ promotion: promotionCtx, typeExamen: selectedExamen, matiereId: selectedMatiereId }}
                peutDemarrer={!!selectedMatiereId && !!selectedExamen && (!!assignment || !!selectedPromotion)}
                onModifie={fetchStats}
            />

            <div className="card noter-copie-form">
                <form onSubmit={handleSubmit}>
                    <div className="card-header-actions">
                        <h2>Saisie Directe</h2>
                        <button type="button" /* onClick={() => setIsHistoryModalOpen(true)} */ className="history-btn" title="Voir toutes les saisies">
                            <FaHistory />
                        </button>
                    </div>

                    {/* ── Mode opérateur assigné ── */}
                    {assignment ? (
                        <div className={`assignment-info-card pop-${assignment.population}`}>
                            <div className="assignment-header">
                                <span className="assign-title"><FaLock /> Session de saisie sécurisée</span>
                            </div>
                            <div className="assignment-details-row">
                                <div className="assign-field"><strong>Matière :</strong> {assignment.matiereNom}</div>
                                <div className="assign-field"><strong>Examen :</strong> {assignment.examen}</div>
                                <div className="assign-field"><strong>Promotion :</strong> {assignment.promotion || 'Toutes'}</div>
                                <div className="assign-field population-highlight">
                                    <strong><FaUsers /> Population :</strong> {getPopulationLabel(assignment.population)}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="free-selectors-box">
                            <div className="form-group">
                                <label>Promotion</label>
                                <select
                                    value={selectedPromotion}
                                    onChange={e => {
                                        setSelectedPromotion(e.target.value);
                                        setSelectedExamen('');
                                        setSelectedMatiereId('');
                                        resetSaisie();
                                    }}
                                    disabled={!!paquet}
                                >
                                    <option value="">-- Choisir --</option>
                                    {promotionsList.map(p => <option key={p} value={p}>{p}</option>)}
                                </select>
                            </div>

                            <div className="form-group">
                                <label>Examen</label>
                                <select
                                    value={selectedExamen}
                                    onChange={e => {
                                        setSelectedExamen(e.target.value);
                                        setSelectedMatiereId('');
                                        resetSaisie();
                                    }}
                                    disabled={!selectedPromotion || loadingExam || !!paquet}
                                    required
                                >
                                    <option value="">-- Choisir --</option>
                                    {filteredExamens.map(ex => <option key={ex.id} value={ex.nom_modele}>{ex.nom_modele}</option>)}
                                </select>
                                {loadingExam && <small className="selector-hint">Chargement...</small>}
                                {!loadingExam && selectedPromotion && filteredExamens.length === 0 && (
                                    <small className="selector-hint selector-hint--warn">Aucun examen pour cette promotion</small>
                                )}
                            </div>

                            <div className="form-group">
                                <label>Matière</label>
                                <select
                                    value={selectedMatiereId}
                                    onChange={handleMatiereChange}
                                    disabled={!selectedExamen || loadingMat || !!paquet}
                                    required
                                >
                                    <option value="">-- Choisir --</option>
                                    {filteredMatieres.map(m => <option key={m.id} value={m.id}>{m.nom_matiere}</option>)}
                                </select>
                                {loadingMat && <small className="selector-hint">Chargement...</small>}
                                {!loadingMat && selectedExamen && filteredMatieres.length === 0 && (
                                    <small className="selector-hint selector-hint--warn">Aucune matière pour cet examen / cette promotion</small>
                                )}
                            </div>
                        </div>
                    )}

                    {!paquetPret && (
                        <div className="paquet-locked-hint">
                            {!paquet
                                ? "Démarrez un comptage de paquet pour pouvoir saisir."
                                : contexteOk
                                    ? "Paquet complet : envoyez-le en validation pour continuer."
                                    : "Votre paquet en cours concerne une autre matière / un autre examen."}
                        </div>
                    )}

                    {/* ── Recherche élève ── */}
                    <div className="form-group search-container">
                        <label>Rechercher un élève</label>
                        <input
                            id="recherche_field"
                            ref={rechercheEleveInputRef}
                            type="text"
                            value={rechercheEleve}
                            onChange={e => { setRechercheEleve(e.target.value); setSelectedEleve(null); }}
                            onFocus={() => setIsSearchFocused(true)}
                            onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
                            placeholder="Nom ou N° Incorp..."
                            autoComplete="off"
                            disabled={!paquetPret}
                            required
                        />
                        {isSearchFocused && elevesTrouves.length > 0 && (
                            <div className="search-results">
                                {elevesTrouves.map(eleve => (
                                    <div key={eleve.id} className="search-result-item" onMouseDown={() => handleSelectEleve(eleve)}>
                                        {formatNomEleve(eleve)}
                                    </div>
                                ))}
                            </div>
                        )}
                        {selectedEleve ? (
                            <small style={{ color: '#38a169', display: 'block', marginTop: '4px' }}>
                                <FaCheckCircle /> Élève sélectionné : {selectedEleve.nom} {selectedEleve.prenom}
                            </small>
                        ) : rechercheEleve.trim().length >= 2 && paquetPret && (
                            <small style={{ color: '#e53e3e', display: 'block', marginTop: '4px' }}>
                                ⚠ Cliquez sur un élève dans la liste pour le sélectionner.
                            </small>
                        )}
                    </div>

                    {/* ── Note ou parcours chronométré ── */}
                    {isMatiereParcours ? (
                        <ParcoursChronoForm
                            onNoteCalculee={(n, d, v, t) => { setNote(n); setParcoursInfo({ duree: d, version: v, temps: t }); }}
                            resetSignal={parcoursResetSignal}
                        />
                    ) : (
                        <div className="form-group">
                            <label>Note / 20</label>
                            <input
                                id="note-input"
                                ref={noteInputRef}
                                type="number"
                                step="0.01"
                                min="0"
                                max="20"
                                value={note}
                                onChange={e => setNote(e.target.value)}
                                disabled={!paquetPret || !selectedEleve}
                                required
                            />
                        </div>
                    )}

                    <button
                        className="btn btn-primary btn-block btn-submit-note"
                        type="submit"
                        disabled={isSubmitting || !paquetPret || !selectedEleve || note === ''}
                    >
                        {isSubmitting ? <><FaSpinner className="spinner" /> Ajout...</> : <><FaSave /> Ajouter à la liste d'attente</>}
                    </button>

                    {message && (
                        <div className={`message ${isError ? 'error' : 'success'}`}>
                            <span>{message}</span>
                        </div>
                    )}
                </form>
            </div>

            {/* ── Liste d'attente du paquet ── */}
            <PaquetListe type="directe" paquetCtl={paquetCtl} onModifie={fetchStats} />

            {/* ── Modal félicitations ── */}
            {isMilestoneModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Félicitations !</h2>
                        <p>Vous venez de franchir un nouveau cap ! Continuez comme ça !</p>
                        <p><strong>{milestoneCount}</strong> notes saisies au total.</p>
                        <button className="btn btn-primary" onClick={() => setIsMilestoneModalOpen(false)}>Continuer</button>
                    </div>
                </div>
            )}

            <style jsx>{`
                .free-selectors-box { background: #f7fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px 18px; margin-bottom: 20px; }
                .selector-hint { display: block; font-size: 0.75rem; color: #718096; margin-top: 3px; }
                .selector-hint--warn { color: #e53e3e; }

                .assignment-info-card { background: #ebf8ff; border: 1px solid #90cdf4; border-radius: 12px; padding: 18px; margin-bottom: 25px; }
                .assignment-info-card.pop-actif   { border-left: 6px solid #48bb78; background: #f0fff4; }
                .assignment-info-card.pop-conseil { border-left: 6px solid #ed8936; background: #fffaf0; }
                .assignment-header { margin-bottom: 10px; border-bottom: 1px solid #bee3f8; padding-bottom: 5px; }
                .assign-title { color: #2c5282; font-weight: 700; display: flex; align-items: center; gap: 10px; }
                .assignment-details-row { display: flex; flex-wrap: wrap; gap: 20px; }
                .assign-field { padding: 4px 0; }
                .population-highlight { background: #fff; padding: 6px 10px; border-radius: 8px; border: 1px solid #e2e8f0; }

                .search-container { position: relative; }
                .search-results { position: absolute; top: 100%; left: 0; right: 0; background: #fff; border: 1px solid #e2e8f0; z-index: 100; max-height: 200px; overflow-y: auto; border-radius: 0 0 8px 8px; box-shadow: 0 4px 10px rgba(0,0,0,0.1); }
                .search-result-item { padding: 10px 12px; cursor: pointer; border-bottom: 1px solid #f7fafc; font-size: 0.9rem; }
                .search-result-item:hover { background: #edf2f7; color: #2b6cb0; }

                .card-header-actions { display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; }
                .history-btn { background: transparent; border: 1px solid #cbd5e0; border-radius: 8px; padding: 8px; cursor: pointer; color: #4a5568; }
                .history-btn:hover { background: #edf2f7; }
                .spinner { animation: sd-spin 1s linear infinite; }
                @keyframes sd-spin { to { transform: rotate(360deg); } }

                .alert { padding: 10px 15px; border-radius: 6px; margin: 10px 0; }
                .alert-danger { background: #fed7d7; color: #9b2c2c; border: 1px solid #feb2b2; }

                .parcours-chrono-box { background: #f7fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 15px; margin-bottom: 15px; }
                .parcours-version-selector { display: flex; gap: 8px; margin-bottom: 8px; }
                .version-btn { flex: 1; padding: 8px 10px; border-radius: 8px; border: 1px solid #cbd5e0; background: #fff; color: #4a5568; font-weight: 600; cursor: pointer; font-size: 0.85rem; }
                .version-btn.active { background: #3182ce; border-color: #3182ce; color: #fff; }
                .parcours-version-desc { display: flex; align-items: center; gap: 6px; font-size: 0.8rem; color: #718096; margin: 0 0 12px 0; }
                .parcours-table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
                .parcours-table th { text-align: left; font-size: 0.85rem; color: #718096; padding-bottom: 6px; }
                .parcours-table td { padding: 4px 6px 4px 0; }
                .parcours-table input[type="time"] { width: 100%; padding: 6px; border: 1px solid #cbd5e0; border-radius: 6px; }
                .parcours-table input[type="time"].invalid { border-color: #e53e3e; background: #fff5f5; }
                .parcours-erreur { color: #e53e3e; font-size: 0.85rem; margin-bottom: 10px; }
                .champ-absent { color: #cbd5e0; display: inline-block; text-align: center; width: 100%; }
                .parcours-result { display: flex; justify-content: space-between; background: #edf2f7; padding: 10px 14px; border-radius: 8px; font-size: 0.95rem; }

                .modal-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; z-index: 1000; }
                .modal-content { background: #fff; padding: 20px; border-radius: 8px; width: 90%; max-width: 500px; }
                .modal-content.large { max-width: 900px; max-height: 85vh; overflow-y: auto; }

                .filtres-historique { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; margin-bottom: 20px; padding: 15px; background: #f7fafc; border-radius: 10px; }
                .filtres-historique .form-group { margin-bottom: 0; min-width: 160px; }
                .groupes-container { max-height: 55vh; overflow-y: auto; }
                .escadron-block { margin-bottom: 20px; }
                .escadron-title { background: #2d3748; color: #fff; padding: 8px 14px; border-radius: 8px 8px 0 0; margin: 0; }
                .peloton-block { border: 1px solid #e2e8f0; border-top: none; }
                .peloton-header { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: #edf2f7; cursor: pointer; font-weight: 600; }
                .peloton-counts { margin-left: auto; display: flex; gap: 10px; font-size: 0.85rem; }
                .count-ok { color: #276749; background: #c6f6d5; padding: 2px 8px; border-radius: 6px; }
                .count-manque { color: #9b2c2c; background: #fed7d7; padding: 2px 8px; border-radius: 6px; }
                .peloton-table { margin: 0; width: 100%; }
                .ligne-manquante { background: #fff5f5; }
                .badge-manquant { display: inline-flex; align-items: center; gap: 6px; color: #c05621; font-weight: 600; font-size: 0.85rem; }
            `}</style>
        </div>
    );
};

export default SaisieDirecte;