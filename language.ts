export type Locale = "ru" | "en";
export let language: Locale =
  localStorage.getItem("language") === "en" ? "en" : "ru";
document.documentElement.lang = language;
export function switchLanguage(next: Locale) {
  localStorage.setItem("language", next);
  document.documentElement.lang = next;
  language = next;
}
const en: Record<string, string> = {
  "Мои аддоны": "My addons",
  Каталог: "Catalog",
  Настройки: "Settings",
  "Язык приложения": "App language",
  Новинка: "New",
  Обновлено: "Updated",
  "Поиск аддонов": "Search addons",
  "Найти аддон": "Find an addon",
  Теги: "Tags",
  Автор: "Author",
  "Все авторы": "All authors",
  Сортировка: "Sort by",
  "По популярности": "Most popular",
  "Последние обновления": "Recently updated",
  Новинки: "New arrivals",
  "Поиск по тегам": "Search tags",
  Готово: "Done",
  "Тег не найден": "No tags found",
  "Уточните поиск, чтобы увидеть другие теги":
    "Refine your search to see more tags",
  "Сочетание тегов": "Match tags",
  "Все выбранные": "All selected",
  "Любой из выбранных": "Any selected",
  "Популярные теги": "Popular tags",
  "Сбросить фильтры": "Reset filters",
  "Подробнее о ": "Details for ",
  "Все теги ": "All tags for ",
  "Все теги": "All tags",
  Скачивания: "Downloads",
  Добавлен: "Added",
  Обновлён: "Updated",
  Подробнее: "Details",
  Назад: "Previous",
  "Кадр ": "Image ",
  Вперёд: "Next",
  Закрыть: "Close",
  "Поиск в моих аддонах": "Search my addons",
  "Выберите папку игры": "Choose the game folder",
  "Укажите папку Аллодов Онлайн, в которой находится data.":
    "Choose the Allods Online folder that contains the data folder.",
  "Выбрать папку": "Choose folder",
  "Аддоны не найдены": "No addons found",
  "Нет проверенных аддонов": "No verified addons",
  "Измените запрос.": "Try a different search.",
  Аддон: "Addon",
  Версия: "Version",
  "В каталоге": "In catalog",
  "Локальный аддон": "Local addon",
  "Не удалось получить и проверить каталог":
    "Could not download and verify the catalog",
  "Проверен каталог №": "Verified catalog #",
  " · Подписи проверены · Аддонов ": " · Signatures verified · Addons ",
  "Папка аддонов не найдена. Выберите папку игры.":
    "Addons folder unavailable. Choose the game folder.",
  "Нет доступа к папке. Проверьте разрешения.":
    "Access denied. Check folder permissions.",
  "Не удалось открыть папку игры. Выберите другую.":
    "Could not open the game folder. Choose another folder.",
  "Папка игры": "Game folder",
  "Найдено аддонов · ": "Addons found · ",
  "Закройте игру, чтобы обновить список аддонов.":
    "Close the game to refresh your addons.",
  "Проверяем, запущена ли игра…": "Checking if the game is running…",
  "Не удалось проверить, запущена ли игра.":
    "Could not check whether the game is running.",
  "Светлая тема": "Light theme",
  "Тёмная тема": "Dark theme",
  "Загружаем каталог…": "Loading catalog…",
  "Каталог недоступен": "Catalog unavailable",
  "Версия 0.2.0": "Version 0.2.0",
  "Папка игры не выбрана": "No game folder selected",
  "Параметры приложения": "App preferences",
  " из ": " of ",
  "Обновить каталог": "Refresh catalog",
  Плитки: "Grid",
  Список: "List",
  "Обновить список": "Refresh list",
  "Загрузка каталога": "Loading catalog",
  "Каталог не прошёл проверку": "Catalog verification failed",
  "Ничего не найдено": "No results",
  "В каталоге пока нет аддонов": "No addons in the catalog yet",
  "Получаем данные из Registry.": "Fetching catalog data.",
  "Проверьте подключение и обновите каталог.":
    "Check your connection and refresh the catalog.",
  "Попробуйте изменить запрос или сбросить фильтры.":
    "Try another search or reset the filters.",
  "Показать ещё": "Show more",
  "Игра запущена": "Game is running",
  "Проверка состояния игры": "Checking game status",
  "Проверяем каталог…": "Verifying catalog…",
  "Список обновится автоматически, когда игра будет закрыта.":
    "The list will refresh automatically when the game closes.",
  "Обновите каталог, чтобы проверить аддоны.":
    "Refresh the catalog to check your addons.",
  "Папка не выбрана": "No folder selected",
  "Выберите папку, в которой установлены Аллоды Онлайн.":
    "Select the folder where Allods Online is installed.",
  МБ: "MB",
  ГБ: "GB",
  "0 МБ": "0 MB",
  "менее 0,1 МБ": "less than 0.1 MB",
  " ГБ": " GB",
  " МБ": " MB",
  "Не удалось прочитать настройки кеша.": "Could not load cache settings.",
  "Кеш очищен": "Cache cleared",
  "Лимит сохранён": "Limit saved",
  "Не удалось очистить кеш.": "Could not clear the cache.",
  "Не удалось сохранить настройки.": "Could not save settings.",
  Кеш: "Cache",
  "Занято ": "Used ",
  "Лимит кеша": "Cache limit",
  "Единица объёма кеша": "Cache size unit",
  Сохранить: "Save",
  Повторить: "Retry",
  "Очистить кеш": "Clear cache",
  "Введите целое число больше нуля.": "Enter a positive whole number.",
  "Изображения и описания аддонов можно загрузить заново.":
    "Addon images and descriptions can be downloaded again.",
  Запуск: "Launch",
  Приложение: "App",
  "Непредвиденная ошибка интерфейса": "Unexpected interface error",
  ОШИБКА: "ERROR",
  ИНФО: "INFO",
  Выгрузка: "Export",
  "Не удалось создать файл логов": "Could not create the log file",
  "Выгрузить логи приложения": "Export app logs",
  "Не удалось сохранить файл.": "Could not save the file.",
  "Логи доступны только до закрытия приложения.":
    "Logs are available until you close the app.",
  Демонстрация: "Demo",
  "Тестовые данные": "Sample data",
  "Демонстрационный каталог": "Demo catalog",
  Демо: "Demo",
};
export function tr(key: string) {
  return language === "en" ? (en[key] ?? key) : key;
}
