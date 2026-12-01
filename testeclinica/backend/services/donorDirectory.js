// Diretório de doadores: visão do animal SEM dados do tutor, que é o que a
// clínica pode ver. Quem decide se um animal está no diretório é isInDirectory.

// Regra atual: o animal entra no diretório quando tem a Anamnese em PDF
// (ela é obrigatória no cadastro). Se a regra mudar, altere só esta função.
function isInDirectory(animalRow) {
  return Boolean(animalRow && String(animalRow.anamnesis_pdf || '').trim());
}

function toDirectoryDto(row) {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    breed: row.breed,
    blood: row.blood || '',
    age: row.age,
    lastCollectionDate: row.last_collection_date || '',
    donatedAmount: row.donated_amount || ''
  };
}

module.exports = { isInDirectory, toDirectoryDto };
