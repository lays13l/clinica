/* Módulo de requisição de doadores pelas clínicas via API + Supabase. */

const clinicContactStatuses = [
    { value: 'pendente', label: 'Pendente' },
    { value: 'em_analise', label: 'Em análise' },
    { value: 'aprovada', label: 'Aprovada' },
    { value: 'atendida', label: 'Atendida' },
    { value: 'recusada', label: 'Recusada' }
];

function clinicContactStatusLabel(status) {
    const match = clinicContactStatuses.find(item => item.value === status);
    return match ? match.label : 'Pendente';
}

function openClinicContactModalWithAnimal(animalName) {
    openClinicContactModal();
    const select = document.getElementById('cc-animal-select');
    if (!select) return;
    const animal = animalsData.find(a => a.name === animalName);
    select.value = animal ? String(animal.id) : animalName;
}

function openClinicContactModal() {
    if (!currentUser || currentUser.role !== 'clinic') {
        showToast('Acesso restrito a clínicas parceiras logadas.');
        return;
    }

    const select = document.getElementById('cc-animal-select');
    select.innerHTML = '';

    if (animalsData.length === 0) {
        select.innerHTML = `<option value="">Nenhum animal cadastrado no sistema</option>`;
    } else {
        animalsData.forEach(a => {
            const opt = document.createElement('option');
            opt.value = String(a.id);
            opt.innerText = `${a.name} (Espécie: ${a.species} - Sangue: ${a.blood || 'N/I'})`;
            select.appendChild(opt);
        });
    }

    document.getElementById('cc-subject').value = '';
    document.getElementById('cc-message').value = '';
    openModal('clinic-contact-modal');
}

async function submitClinicContact(e) {
    e.preventDefault();
    const animalSelected = document.getElementById('cc-animal-select').value;
    const subject = document.getElementById('cc-subject').value.trim();
    const message = document.getElementById('cc-message').value.trim();

    try {
        const res = await API.createClinicContact({
            animalId: animalSelected ? Number(animalSelected) : null,
            subject,
            message
        });
        closeModal('clinic-contact-modal');
        showToast(res.message || 'Requisição de doador enviada com sucesso!');
        await syncAllDataFromServer();
    } catch (err) {
        showToast(err.message || 'Erro ao enviar requisição.');
    }
}

function renderClinicContactsList() {
    const listContainer = document.getElementById('clinic-requests-list');
    if (listContainer) {
        listContainer.innerHTML = '';

        const myContacts = clinicContacts.filter(c =>
            currentUser && currentUser.role === 'clinic' &&
            ((c.clinicName || '').toLowerCase() === currentUser.name.toLowerCase() ||
                (c.clinicId && currentUser.clinicId && Number(c.clinicId) === Number(currentUser.clinicId)))
        );

        if (myContacts.length === 0) {
            listContainer.innerHTML = `<p class="request-empty">Nenhuma requisição de doador enviada até o momento.</p>`;
        } else {
            myContacts.slice(-5).reverse().forEach(item => {
                const div = document.createElement('div');
                div.className = 'request-item';
                div.innerHTML = `
                    <div class="request-item__top">
                        <strong>${escapeHtml(item.subject)}</strong>
                        <span class="request-item__status">${escapeHtml(clinicContactStatusLabel(item.status))}</span>
                    </div>
                    <p><strong>Animal:</strong> ${escapeHtml(item.animal)}</p>
                    <p>${escapeHtml(item.message)}</p>
                    ${item.response ? `<p><strong>Resposta da Coordenação:</strong> ${escapeHtml(item.response)}</p>` : ''}
                    <small>Enviado em: ${escapeHtml(item.date)}</small>
                `;
                listContainer.appendChild(div);
            });
        }
    }

    const adminContainer = document.getElementById('admin-clinic-requests');
    const adminTable = document.getElementById('admin-clinic-requests-tbody');
    if (!adminContainer || !adminTable) return;

    const isAdmin = currentUser && currentUser.role === 'admin';
    adminContainer.classList.toggle('hidden', !isAdmin);
    adminTable.innerHTML = '';

    if (!isAdmin) return;
    if (clinicContacts.length === 0) {
        adminTable.innerHTML = `<tr><td colspan="6" class="cell-empty">Nenhuma solicitação de doador recebida.</td></tr>`;
        return;
    }

    clinicContacts.slice().reverse().forEach(item => {
        const options = clinicContactStatuses.map(status => `
            <option value="${status.value}" ${item.status === status.value ? 'selected' : ''}>${status.label}</option>
        `).join('');
        const row = document.createElement('tr');
        row.innerHTML = `
            <td data-label="Data">${escapeHtml(item.date)}</td>
            <td data-label="Clínica">${escapeHtml(item.clinicName)}</td>
            <td data-label="Animal">${escapeHtml(item.animal)}${item.tutor ? `<br><small>Tutor: ${escapeHtml(item.tutor.name)}${item.tutor.email ? ` (${escapeHtml(item.tutor.email)})` : ''}</small>` : ''}</td>
            <td data-label="Solicitação">
                <strong>${escapeHtml(item.subject)}</strong>
                <p>${escapeHtml(item.message)}</p>
            </td>
            <td data-label="Status">${escapeHtml(clinicContactStatusLabel(item.status))}</td>
            <td data-label="Atendimento">
                <div class="table-actions">
                    <select id="clinic-contact-status-${Number(item.id)}" aria-label="Status da solicitação de ${escapeHtml(item.clinicName)}">
                        ${options}
                    </select>
                    <textarea id="clinic-contact-response-${Number(item.id)}" rows="2" maxlength="2000"
                        placeholder="Resposta para a clínica (opcional)"
                        aria-label="Resposta para ${escapeHtml(item.clinicName)}">${escapeHtml(item.response || '')}</textarea>
                    <button class="btn btn--soft btn--sm" onclick="updateClinicContactStatus(${Number(item.id)})">Atualizar</button>
                </div>
            </td>
        `;
        adminTable.appendChild(row);
    });
}

async function updateClinicContactStatus(id) {
    const select = document.getElementById(`clinic-contact-status-${id}`);
    if (!select) return;
    const responseField = document.getElementById(`clinic-contact-response-${id}`);

    try {
        const res = await API.updateClinicContact(id, {
            status: select.value,
            response: responseField ? responseField.value.trim() : ''
        });
        showToast(res.message || 'Status da solicitação atualizado.');
        await syncAllDataFromServer();
    } catch (err) {
        showToast(err.message || 'Erro ao atualizar a solicitação.');
    }
}
