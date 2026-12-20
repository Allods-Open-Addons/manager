export type Locale = "ru" | "en";
export let language: Locale =
  localStorage.getItem("language") === "en" ? "en" : "ru";
document.documentElement.lang = language;
export function switchLanguage(next: Locale) {
  document.documentElement.lang = next;
  language = next;
}
const en: Record<string, string> = {
  Установить: "Install",
  Переустановить: "Reinstall",
  "Переустановить аддон?": "Reinstall addon?",
  "Обновить аддон?": "Update addon?",
  Отмена: "Cancel",
  Установка: "Installing",
  Установлено: "Installed",
  Удалить: "Remove",
  "Аддон удалён": "Add-on removed",
  "Не удалось сохранить копию. Удаление отменено.":
    "Could not save a backup. Removal canceled.",
  "Не удалось удалить аддон.": "Could not remove the add-on.",
  "Удалить аддон?": "Remove add-on?",
  "Перед удалением сохраним копию аддона и его настроек.":
    "The add-on and its settings will be backed up before removal.",
  "Оставить настройки в игре": "Keep settings in the game",
  Заменить: "Replace",
  "Заменить файлы аддона?": "Replace add-on files?",
  "Неизвестная версия": "Unknown version",
  "Подлинность текущих файлов не подтверждена. Они будут заменены версией из каталога.":
    "The existing files could not be verified. The catalog version will replace them.",
  "Путь занят": "Path in use",
  "Перед установкой сохраним копию аддона и его настроек.":
    "We will save a copy of the addon and its settings before installation.",
  "Не удалось сохранить копию. Установка отменена.":
    "Could not save a copy. Installation cancelled.",
  "Путь занят. Проверьте папку аддонов.":
    "Path in use. Check the addons folder.",
  "Не удалось вернуть файлы. Проверьте сохранённую копию.":
    "Could not restore files. Check the saved copy.",
  "Закройте игру и повторите попытку.": "Close the game and try again.",
  "Установка не выполнена. Проверьте папку игры и подключение.":
    "Installation failed. Check the game folder and your connection.",
  "Переустановить все": "Reinstall all",
  "Переустановить текущие версии всех аддонов":
    "Reinstall all addons at their current versions",
  "Будут установлены версии из каталога. Перед каждой установкой сохраним копию. При ошибке очередь остановится.":
    "The catalog versions will be installed. Each add-on is backed up first. The queue stops on error.",
  "Обновить все": "Update all",
  Обновить: "Update",
  "Установлена последняя версия": "Up to date",
  "Действия применяются ко всем аддонам независимо от поиска.":
    "Bulk actions include all addons regardless of search.",
  "Сохраняем копии настроек…": "Saving settings copies…",
  "Проверяем файлы…": "Checking files…",
  "Переустанавливаем аддоны…": "Reinstalling addons…",
  "Обновляем аддоны…": "Updating addons…",
  "Переустановлено аддонов · ": "Reinstalled addons · ",
  "Сворачивать в трей при закрытии окна":
    "Minimize to the system tray on close",
  "Если выключено, закрытие окна завершает работу Manager.":
    "When off, closing the window exits Manager.",
  "Игра запущена. Показан последний сохранённый список.":
    "Game running. Showing the last saved list.",
  "Запускать при входе в Windows": "Start when I sign in to Windows",
  "Автоматически обновлять аддоны": "Update addons automatically",
  "Не удалось изменить настройку.": "Could not change this setting.",
  "Только при закрытой игре. Перед обновлением сохраняется копия.":
    "Only when the game is closed. A copy is saved before updating.",
  "Запускать Manager для текущего пользователя.":
    "Start Manager for the current user.",
  "Автообновление аддонов": "Automatic addon updates",
  "Обновлено аддонов · ": "Updated addons · ",
  "Не удалось обновить · ": "Failed to update · ",

  "Настройки недоступны. Проверьте файл settings.json.":
    "Settings unavailable. Check settings.json.",
  "Получаем актуальный каталог…": "Fetching the latest catalog…",
  "Проверяем подлинность каталога…": "Verifying catalog authenticity…",
  "Загружаем список аддонов…": "Loading addons…",
  "Готовим демонстрационный каталог…": "Preparing the demo catalog…",
  "Загружаем описание…": "Loading description…",
  "Изображение недоступно": "Image unavailable",
  "Мои аддоны": "My addons",
  Каталог: "Catalog",
  Настройки: "Settings",
  Язык: "Language",
  Масштаб: "Scale",
  Интерфейс: "Interface",
  Системное: "System",
  "Проверить наличие обновлений": "Check for updates",
  "Доступно обновление Manager": "Manager update available",
  "Обновить приложение сейчас?": "Update the app now?",
  Позже: "Later",
  "Обновить приложение": "Update app",
  "Проверяем обновления…": "Checking for updates…",
  "Загружаем и проверяем обновление…": "Downloading and verifying update…",
  "Доступна версия": "Available version",
  "Обновлений нет": "Up to date",
  "Обновление установлено. Перезапустите приложение.":
    "Update installed. Restart the app.",
  "Демонстрация завершена. Файлы не изменены.":
    "Demo complete. No files changed.",
  "Не удалось проверить обновления.": "Could not check for updates.",
  "Выпуски пока недоступны.": "Releases are not available yet.",
  "Не удалось проверить подпись обновления.":
    "Could not verify the update signature.",
  "Обновление недоступно в этой сборке.":
    "Updates are unavailable in this build.",
  "Не удалось установить обновление.": "Could not install the update.",
  "Не удалось скачать обновление.": "Could not download the update.",
  "Обновление приложения": "App update",
  "Не удалось изменить масштаб.": "Could not change the scale.",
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
