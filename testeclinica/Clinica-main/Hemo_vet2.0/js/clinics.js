/* Módulo de clínicas parceiras via API + Supabase.
   Visitante/tutor veem só as aprovadas; a Coordenação vê todas e aprova,
   suspende ou exclui. */

// "Parceiro Credenciado" (status original) vale como aprovada.
function clinicStatusIsApproved(status) {
    return !status || status === 'Parceiro Credenciado' || status === 'Aprovada';
}

function clinicStatusBadge(status) {
    const label = status || 'Parceiro Credenciado';
    const kind = clinicStatusIsApproved(status) ? 'badge--ok' : (status === 'Suspensa' ? 'badge--bad' : 'badge--warn');
    return `<span class="badge ${kind}">${escapeHtml(label)}</span>`;
}

function clinicApprovalActions(clinic) {
    const id = Number(clinic.id);
    if (clinic.status === 'Pendente') {
        return `<button onclick="setClinicStatus(${id}, 'Aprovada')" class="btn btn--ok btn--sm">${icon('check')} Aprovar</button>
                <button onclick="setClinicStatus(${id}, 'Suspensa')" class="btn btn--soft btn--sm">Recusar</button>`;
    }
    if (clinicStatusIsApproved(clinic.status)) {
        return `<button onclick="setClinicStatus(${id}, 'Suspensa')" class="btn btn--soft btn--sm">Suspender</button>`;
    }
    return `<button onclick="setClinicStatus(${id}, 'Aprovada')" class="btn btn--ok btn--sm">Reativar</button>`;
}

function renderClinics() {
    const grid = document.getElementById('clinics-grid');
    if (!grid) return;
    grid.innerHTML = '';

    let listToRender = clinicsData;

    if (currentUser && currentUser.role === 'clinic') {
        listToRender = clinicsData.filter(c =>
            (currentUser.clinicId && Number(c.id) === Number(currentUser.clinicId)) ||
            (c.email && currentUser.email && c.email.toLowerCase() === currentUser.email.toLowerCase()) ||
            (c.name && currentUser.name && c.name.toLowerCase() === currentUser.name.toLowerCase())
        );

        if (listToRender.length === 0) {
            listToRender = [{
                id: currentUser.clinicId || 0,
                name: currentUser.name,
                email: currentUser.email,
                status: 'Parceiro Credenciado'
            }];
        }
    }

    if (listToRender.length === 0) {
        grid.innerHTML = `<div class="empty-state"><span class="empty-state__icon">${icon('building-2')}</span><p>Nenhuma clínica parceira cadastrada no momento.</p></div>`;
        return;
    }

    listToRender.forEach(clinic => {
        const isAdmin = currentUser && currentUser.role === 'admin';

        const card = document.createElement('article');
        card.className = 'clinic-card';
        card.innerHTML = `
            <div>
                <div class="clinic-card__top">
                    <span class="chip">Campina Grande - PB</span>
                    ${clinicStatusBadge(clinic.status)}
                </div>
                <h3>${escapeHtml(clinic.name)}</h3>
                <p class="clinic-card__desc">Parceiro credenciado com requisições e transferências integradas.</p>
                <ul class="facts">
                    <li>${icon('id-card')}<span>${escapeHtml(clinic.crmv || 'CRMV-PB')} · CNPJ: ${escapeHtml(clinic.cnpj || 'Cadastrado')}</span></li>
                    <li>${icon('map-pin')}<span>${escapeHtml(clinic.address || 'Campina Grande - PB')}</span></li>
                    <li>${icon('phone')}<span>${escapeHtml(clinic.phone || '(83) 3300-0000')}</span></li>
                    <li>${icon('mail')}<span>${escapeHtml(clinic.email)}</span></li>
                </ul>
            </div>
            ${isAdmin ? `
                <div class="clinic-card__foot">
                    ${clinicApprovalActions(clinic)}
                    <button onclick="deleteClinic(${Number(clinic.id)})" class="btn btn--danger-soft btn--sm">${icon('trash-2')} Excluir Clínica Parceira</button>
                </div>
            ` : ''}
        `;
        grid.appendChild(card);
    });
}

async function setClinicStatus(id, status) {
    try {
        const res = await API.updateClinic(id, { status });
        showToast(res.message || 'Status da clínica atualizado.');
        await syncAllDataFromServer();
    } catch (err) {
        showToast(err.message || 'Erro ao atualizar a clínica.');
    }
}

async function deleteClinic(id) {
    try {
        const res = await API.deleteClinic(id);
        showToast(res.message || 'Clínica parceira removida com sucesso.');
        await syncAllDataFromServer();
    } catch (err) {
        showToast(err.message || 'Erro ao remover clínica parceira.');
    }
}