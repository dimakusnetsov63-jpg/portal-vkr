import catalog from "./catalog.json";

export const contractTemplates = catalog;

export const contractFields = {
  signed: { label: "Дата договора", type: "date", tokens: ["День", "Месяц", "МесяцЧ", "Год"] },
  end: { label: "Дата окончания договора", type: "date", tokens: ["Срок числом", "Срок словами"] },
  start: { label: "Дата начала работ", type: "date", tokens: ["День1", "Месяц1", "Год1"] },
  surname: { label: "Фамилия", type: "text", tokens: ["Ф"] },
  name: { label: "Имя", type: "text", tokens: ["И"] },
  patronymic: { label: "Отчество (при наличии)", type: "text", tokens: ["О"], optional: true },
  birthday: { label: "Дата рождения", type: "date", tokens: ["Дата рождения"] },
  passport: { label: "Серия и номер паспорта", type: "text", tokens: ["Серия, номер П"] },
  issued: { label: "Дата выдачи паспорта", type: "date", tokens: ["Дата выдачи"] },
  issuer: { label: "Кем выдан паспорт", type: "text", tokens: ["Кем выдан"] },
  address: { label: "Адрес регистрации", type: "text", tokens: ["Регистрация"] },
  inn: { label: "ИНН", type: "text", tokens: ["ИНН"] },
  snils: { label: "СНИЛС", type: "text", tokens: ["СНИЛС"] },
  phone: { label: "Телефон", type: "tel", tokens: ["Телефон"] },
  city: { label: "Город", type: "text", tokens: ["Город"] },
  fee: { label: "Оплата", type: "text", tokens: ["Плата"] },
  hours: { label: "Количество рабочих часов", type: "text", tokens: ["График"] },
} satisfies Record<string, { label: string; type: string; tokens: string[]; optional?: boolean }>;

export type ContractTemplate = (typeof contractTemplates)[number];
export type FieldId = keyof typeof contractFields;

export function fieldsFor(template: ContractTemplate) {
  return (Object.keys(contractFields) as FieldId[]).filter((key) =>
    contractFields[key].tokens.some((token) => template.tokens.includes(token)),
  );
}

export function fieldRequired(key: FieldId) {
  return key !== "patronymic";
}

export function templateFitsProject(template: ContractTemplate, project: string) {
  return template.project === null || template.project.toLowerCase() === project.trim().toLowerCase();
}

export const contractMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
