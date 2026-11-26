/* Inicialização. Carregar por último. */
window.onload = async function() {
    if (authToken) {
        try {
            const res = await API.me();
            currentUser = res.user;
        } catch (err) {
            if (err.status === 401) {
                setAuthToken(null);
                currentUser = null;
            } else {
                showToast(err.message || 'Não foi possível restaurar sua sessão.');
            }
        }
    }

    updateAuthUI();
    await syncAllDataFromServer();

    const activeTab = document.querySelector('.tab-content:not(.hidden)');
    switchTab(activeTab ? activeTab.id.replace('tab-', '') : 'home');
};

// Esc fecha qualquer modal aberto.
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.modal:not(.hidden)').forEach(m => closeModal(m.id));
});
