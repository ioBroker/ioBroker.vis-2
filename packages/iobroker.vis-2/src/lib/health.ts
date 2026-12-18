/**
 * What vis-2 reports to the system health of admin (message `getHealth`, `common.supportedMessages.health`): what
 * only the adapter knows. A finding is a condition, not an event: it is reported as long as it is true, and admin
 * drops it when it is no longer reported.
 */
import type { RemoteWidgetProblem } from './remoteWidgets';

type Languages = 'en' | 'de' | 'ru' | 'pt' | 'nl' | 'fr' | 'it' | 'es' | 'pl' | 'uk' | 'zh-cn';
type Texts = Record<Languages, string>;

/** One finding, as admin wants it */
export interface HealthFinding {
    check: string;
    severity: 'error' | 'warning' | 'info';
    lens?: 'running' | 'config' | 'devices' | 'security' | 'recovery' | 'tidy';
    subject?: string;
    title: Texts;
    message: Texts;
    link?: string;
}

/**
 * Why a license is not valid:
 * - `missing` - no license is entered, or the license manager has none for this version on this system
 * - `expired` - it has ended (`end`)
 * - `otherAdapter` - it is for another adapter (`detail`: the name in the license)
 * - `otherVersion` - it is for another major version (`detail`: `name@version` of the license)
 * - `otherDevice` - it is bound to the UUID of another system
 * - `freeOnCommercial` - a free license on a device of a vendor
 * - `rejected` - iobroker.net said no (`detail`: its answer)
 * - `notVerified` - it could not be checked: iobroker.net was not reachable and the license cannot be checked without
 *   it, or it cannot be decoded (`detail`: the error)
 */
export type LicenseReason =
    | 'missing'
    | 'expired'
    | 'otherAdapter'
    | 'otherVersion'
    | 'otherDevice'
    | 'freeOnCommercial'
    | 'rejected'
    | 'notVerified';

/** What is wrong with a license */
export type LicenseProblem =
    | {
          reason: 'expired';
          /** When it ended, in ms */
          end: number;
      }
    | {
          reason: Exclude<LicenseReason, 'expired'>;
          /** What the reason names, in English: the other adapter, the answer of iobroker.net, the error */
          detail?: string;
      };

/** What the adapter knows, see {@link healthFindings} */
export interface HealthInput {
    /** What is wrong with the license of vis-2, null if it is valid or was not checked yet */
    license: LicenseProblem | null;
    /** When the valid license of vis-2 ends, in ms; null if it does not end or it is not known */
    licenseEnd?: number | null;
    /** The error of the last upload of the files into the file storage, null if it ran through */
    uploadError?: string | null;
    /** A widget file that the file storage still lacked after the last upload, e.g. `widgets/basic.html` */
    missingWidgetFile?: string | null;
    /** The widgets of adapters on other hosts that could not be fetched */
    remoteWidgets?: RemoteWidgetProblem[];
    /** The widget adapters whose license was found not valid when a browser asked for it */
    widgetLicenses?: { adapter: string; problem: LicenseProblem }[];
}

/** A license that ends within this time is reported */
export const LICENSE_WARN_MS = 14 * 24 * 3_600_000;

/** Where the licenses are bought */
const LICENSE_PAGE = 'https://iobroker.net/www/pricing';

/** The reasons for which a new license is needed: the finding links to the shop instead of the settings */
const NEW_LICENSE_NEEDED: LicenseReason[] = ['missing', 'expired', 'otherVersion'];

const LANGUAGES: Languages[] = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

/** A text from outside (an error, an answer of a server) is cut, so that the message stays short */
const MAX_DETAIL = 200;

const TITLES: Record<'licenseInvalid' | 'licenseExpiring' | 'widgetFilesMissing' | 'widgetLicenseInvalid', Texts> = {
    licenseInvalid: {
        en: 'Licenses that are not valid',
        de: 'Ungültige Lizenzen',
        ru: 'Недействительные лицензии',
        pt: 'Licenças inválidas',
        nl: 'Ongeldige licenties',
        fr: 'Licences non valides',
        it: 'Licenze non valide',
        es: 'Licencias no válidas',
        pl: 'Nieważne licencje',
        uk: 'Недійсні ліцензії',
        'zh-cn': '无效的许可证',
    },
    licenseExpiring: {
        en: 'Licenses that expire soon',
        de: 'Lizenzen, die bald ablaufen',
        ru: 'Лицензии, срок действия которых скоро истекает',
        pt: 'Licenças que expiram em breve',
        nl: 'Licenties die binnenkort verlopen',
        fr: 'Licences qui expirent bientôt',
        it: 'Licenze in scadenza',
        es: 'Licencias que caducan pronto',
        pl: 'Licencje, które wkrótce wygasają',
        uk: 'Ліцензії, термін дії яких скоро закінчується',
        'zh-cn': '即将到期的许可证',
    },
    widgetFilesMissing: {
        en: 'Widgets that cannot be loaded',
        de: 'Widgets, die nicht geladen werden können',
        ru: 'Виджеты, которые не удаётся загрузить',
        pt: 'Widgets que não podem ser carregados',
        nl: 'Widgets die niet geladen kunnen worden',
        fr: 'Widgets qui ne peuvent pas être chargés',
        it: 'Widget che non possono essere caricati',
        es: 'Widgets que no se pueden cargar',
        pl: 'Widżety, których nie można załadować',
        uk: 'Віджети, які не вдається завантажити',
        'zh-cn': '无法加载的小部件',
    },
    widgetLicenseInvalid: {
        en: 'Widget sets without a valid license',
        de: 'Widget-Sets ohne gültige Lizenz',
        ru: 'Наборы виджетов без действительной лицензии',
        pt: 'Conjuntos de widgets sem licença válida',
        nl: 'Widgetsets zonder geldige licentie',
        fr: 'Jeux de widgets sans licence valide',
        it: 'Set di widget senza licenza valida',
        es: 'Conjuntos de widgets sin licencia válida',
        pl: 'Zestawy widżetów bez ważnej licencji',
        uk: 'Набори віджетів без дійсної ліцензії',
        'zh-cn': '没有有效许可证的小部件集',
    },
};

const MESSAGES: Record<
    'licenseInvalid' | 'licenseExpiring' | 'widgetLicenseInvalid' | 'uploadFailed' | 'fileMissing' | 'fetchFailed',
    Texts
> = {
    licenseInvalid: {
        en: 'The license of vis-2 is not valid: {reason}',
        de: 'Die Lizenz von vis-2 ist nicht gültig: {reason}',
        ru: 'Лицензия vis-2 недействительна: {reason}',
        pt: 'A licença do vis-2 não é válida: {reason}',
        nl: 'De licentie van vis-2 is niet geldig: {reason}',
        fr: "La licence de vis-2 n'est pas valide : {reason}",
        it: 'La licenza di vis-2 non è valida: {reason}',
        es: 'La licencia de vis-2 no es válida: {reason}',
        pl: 'Licencja vis-2 jest nieważna: {reason}',
        uk: 'Ліцензія vis-2 недійсна: {reason}',
        'zh-cn': 'vis-2 的许可证无效：{reason}',
    },
    licenseExpiring: {
        en: 'The license of vis-2 ends on {date}',
        de: 'Die Lizenz von vis-2 endet am {date}',
        ru: 'Лицензия vis-2 заканчивается {date}',
        pt: 'A licença do vis-2 termina em {date}',
        nl: 'De licentie van vis-2 eindigt op {date}',
        fr: 'La licence de vis-2 se termine le {date}',
        it: 'La licenza di vis-2 termina il {date}',
        es: 'La licencia de vis-2 termina el {date}',
        pl: 'Licencja vis-2 kończy się {date}',
        uk: 'Ліцензія vis-2 закінчується {date}',
        'zh-cn': 'vis-2 的许可证将于 {date} 到期',
    },
    widgetLicenseInvalid: {
        en: 'The license of the widget set {adapter} is not valid: {reason}',
        de: 'Die Lizenz des Widget-Sets {adapter} ist nicht gültig: {reason}',
        ru: 'Лицензия набора виджетов {adapter} недействительна: {reason}',
        pt: 'A licença do conjunto de widgets {adapter} não é válida: {reason}',
        nl: 'De licentie van de widgetset {adapter} is niet geldig: {reason}',
        fr: "La licence du jeu de widgets {adapter} n'est pas valide : {reason}",
        it: 'La licenza del set di widget {adapter} non è valida: {reason}',
        es: 'La licencia del conjunto de widgets {adapter} no es válida: {reason}',
        pl: 'Licencja zestawu widżetów {adapter} jest nieważna: {reason}',
        uk: 'Ліцензія набору віджетів {adapter} недійсна: {reason}',
        'zh-cn': '小部件集 {adapter} 的许可证无效：{reason}',
    },
    uploadFailed: {
        en: 'vis-2 could not write its files into the file storage, so views and widgets may be missing or outdated ({detail})',
        de: 'vis-2 konnte seine Dateien nicht in den Dateispeicher schreiben, daher können Views und Widgets fehlen oder veraltet sein ({detail})',
        ru: 'vis-2 не смог записать свои файлы в файловое хранилище, поэтому представления и виджеты могут отсутствовать или быть устаревшими ({detail})',
        pt: 'O vis-2 não conseguiu gravar os seus ficheiros no armazenamento de ficheiros, por isso podem faltar vistas e widgets ou estar desatualizados ({detail})',
        nl: 'vis-2 kon zijn bestanden niet naar de bestandsopslag schrijven, daardoor kunnen views en widgets ontbreken of verouderd zijn ({detail})',
        fr: "vis-2 n'a pas pu écrire ses fichiers dans le stockage de fichiers, des vues et des widgets peuvent donc manquer ou être obsolètes ({detail})",
        it: "vis-2 non è riuscito a scrivere i suoi file nell'archivio dei file, quindi viste e widget possono mancare o essere obsoleti ({detail})",
        es: 'vis-2 no pudo escribir sus archivos en el almacenamiento de archivos, por lo que pueden faltar vistas y widgets o estar desactualizados ({detail})',
        pl: 'vis-2 nie mógł zapisać swoich plików w magazynie plików, dlatego może brakować widoków i widżetów lub mogą być nieaktualne ({detail})',
        uk: 'vis-2 не зміг записати свої файли у файлове сховище, тому представлення та віджети можуть бути відсутні або застарілі ({detail})',
        'zh-cn': 'vis-2 无法将其文件写入文件存储，因此视图和小部件可能缺失或已过时（{detail}）',
    },
    fileMissing: {
        en: 'The widget file {file} is missing in the file storage of vis-2, so these widgets are not shown. Run "iobroker upload vis-2"',
        de: 'Die Widget-Datei {file} fehlt im Dateispeicher von vis-2, daher werden diese Widgets nicht angezeigt. „iobroker upload vis-2“ ausführen',
        ru: 'Файл виджетов {file} отсутствует в файловом хранилище vis-2, поэтому эти виджеты не показываются. Выполните «iobroker upload vis-2»',
        pt: 'O ficheiro de widgets {file} falta no armazenamento de ficheiros do vis-2, por isso estes widgets não são mostrados. Execute "iobroker upload vis-2"',
        nl: 'Het widgetbestand {file} ontbreekt in de bestandsopslag van vis-2, daardoor worden deze widgets niet getoond. Voer "iobroker upload vis-2" uit',
        fr: 'Le fichier de widgets {file} manque dans le stockage de fichiers de vis-2, ces widgets ne sont donc pas affichés. Exécutez « iobroker upload vis-2 »',
        it: 'Il file dei widget {file} manca nell\'archivio dei file di vis-2, quindi questi widget non vengono mostrati. Eseguire "iobroker upload vis-2"',
        es: 'El archivo de widgets {file} falta en el almacenamiento de archivos de vis-2, por lo que estos widgets no se muestran. Ejecute "iobroker upload vis-2"',
        pl: 'W magazynie plików vis-2 brakuje pliku widżetów {file}, dlatego te widżety nie są wyświetlane. Uruchom „iobroker upload vis-2”',
        uk: 'Файл віджетів {file} відсутній у файловому сховищі vis-2, тому ці віджети не показуються. Виконайте «iobroker upload vis-2»',
        'zh-cn': 'vis-2 的文件存储中缺少小部件文件 {file}，因此这些小部件无法显示。请运行 "iobroker upload vis-2"',
    },
    fetchFailed: {
        en: 'The widgets of {adapter} could not be fetched from host {host}, so they are not shown ({detail})',
        de: 'Die Widgets von {adapter} konnten nicht vom Host {host} geholt werden und werden daher nicht angezeigt ({detail})',
        ru: 'Не удалось получить виджеты {adapter} с хоста {host}, поэтому они не показываются ({detail})',
        pt: 'Não foi possível obter os widgets de {adapter} do host {host}, por isso não são mostrados ({detail})',
        nl: 'De widgets van {adapter} konden niet van host {host} worden opgehaald en worden daarom niet getoond ({detail})',
        fr: "Les widgets de {adapter} n'ont pas pu être récupérés depuis l'hôte {host} et ne sont donc pas affichés ({detail})",
        it: "Non è stato possibile recuperare i widget di {adapter} dall'host {host}, quindi non vengono mostrati ({detail})",
        es: 'No se pudieron obtener los widgets de {adapter} del host {host}, por lo que no se muestran ({detail})',
        pl: 'Nie udało się pobrać widżetów {adapter} z hosta {host}, dlatego nie są wyświetlane ({detail})',
        uk: 'Не вдалося отримати віджети {adapter} з хоста {host}, тому вони не показуються ({detail})',
        'zh-cn': '无法从主机 {host} 获取 {adapter} 的小部件，因此它们无法显示（{detail}）',
    },
};

/** The reasons, as the end of a sentence after "The license ... is not valid:" */
const REASONS: Record<LicenseReason, Texts> = {
    missing: {
        en: 'no license was found',
        de: 'es wurde keine Lizenz gefunden',
        ru: 'лицензия не найдена',
        pt: 'não foi encontrada nenhuma licença',
        nl: 'er is geen licentie gevonden',
        fr: "aucune licence n'a été trouvée",
        it: 'non è stata trovata nessuna licenza',
        es: 'no se encontró ninguna licencia',
        pl: 'nie znaleziono licencji',
        uk: 'ліцензію не знайдено',
        'zh-cn': '未找到许可证',
    },
    expired: {
        en: 'it ended on {date}',
        de: 'sie ist am {date} abgelaufen',
        ru: 'срок её действия истёк {date}',
        pt: 'terminou em {date}',
        nl: 'deze is op {date} verlopen',
        fr: 'elle a expiré le {date}',
        it: 'è scaduta il {date}',
        es: 'caducó el {date}',
        pl: 'wygasła {date}',
        uk: 'термін її дії закінчився {date}',
        'zh-cn': '已于 {date} 到期',
    },
    otherAdapter: {
        en: 'it is for another adapter ({detail})',
        de: 'sie gilt für einen anderen Adapter ({detail})',
        ru: 'она выдана для другого адаптера ({detail})',
        pt: 'é para outro adaptador ({detail})',
        nl: 'deze is voor een andere adapter ({detail})',
        fr: 'elle est destinée à un autre adaptateur ({detail})',
        it: 'è per un altro adattatore ({detail})',
        es: 'es para otro adaptador ({detail})',
        pl: 'dotyczy innego adaptera ({detail})',
        uk: 'вона для іншого адаптера ({detail})',
        'zh-cn': '它适用于其他适配器（{detail}）',
    },
    otherVersion: {
        en: 'it is for another version of the adapter ({detail})',
        de: 'sie gilt für eine andere Version des Adapters ({detail})',
        ru: 'она выдана для другой версии адаптера ({detail})',
        pt: 'é para outra versão do adaptador ({detail})',
        nl: 'deze is voor een andere versie van de adapter ({detail})',
        fr: "elle est destinée à une autre version de l'adaptateur ({detail})",
        it: "è per un'altra versione dell'adattatore ({detail})",
        es: 'es para otra versión del adaptador ({detail})',
        pl: 'dotyczy innej wersji adaptera ({detail})',
        uk: 'вона для іншої версії адаптера ({detail})',
        'zh-cn': '它适用于该适配器的其他版本（{detail}）',
    },
    otherDevice: {
        en: 'it is bound to another ioBroker system',
        de: 'sie ist an ein anderes ioBroker-System gebunden',
        ru: 'она привязана к другой системе ioBroker',
        pt: 'está vinculada a outro sistema ioBroker',
        nl: 'deze is gebonden aan een ander ioBroker-systeem',
        fr: 'elle est liée à un autre système ioBroker',
        it: 'è legata a un altro sistema ioBroker',
        es: 'está vinculada a otro sistema ioBroker',
        pl: 'jest powiązana z innym systemem ioBroker',
        uk: 'вона привʼязана до іншої системи ioBroker',
        'zh-cn': '它绑定到另一个 ioBroker 系统',
    },
    freeOnCommercial: {
        en: 'a free license cannot be used on this device',
        de: 'eine kostenlose Lizenz kann auf diesem Gerät nicht verwendet werden',
        ru: 'бесплатную лицензию нельзя использовать на этом устройстве',
        pt: 'uma licença gratuita não pode ser usada neste dispositivo',
        nl: 'een gratis licentie kan op dit apparaat niet worden gebruikt',
        fr: 'une licence gratuite ne peut pas être utilisée sur cet appareil',
        it: 'una licenza gratuita non può essere usata su questo dispositivo',
        es: 'una licencia gratuita no se puede usar en este dispositivo',
        pl: 'darmowej licencji nie można używać na tym urządzeniu',
        uk: 'безкоштовну ліцензію не можна використовувати на цьому пристрої',
        'zh-cn': '免费许可证不能在此设备上使用',
    },
    rejected: {
        en: 'iobroker.net rejected it ({detail})',
        de: 'iobroker.net hat sie abgelehnt ({detail})',
        ru: 'iobroker.net отклонил её ({detail})',
        pt: 'o iobroker.net rejeitou-a ({detail})',
        nl: 'iobroker.net heeft deze geweigerd ({detail})',
        fr: "iobroker.net l'a refusée ({detail})",
        it: "iobroker.net l'ha rifiutata ({detail})",
        es: 'iobroker.net la rechazó ({detail})',
        pl: 'iobroker.net ją odrzucił ({detail})',
        uk: 'iobroker.net її відхилив ({detail})',
        'zh-cn': 'iobroker.net 拒绝了它（{detail}）',
    },
    notVerified: {
        en: 'it could not be checked ({detail})',
        de: 'sie konnte nicht geprüft werden ({detail})',
        ru: 'её не удалось проверить ({detail})',
        pt: 'não foi possível verificá-la ({detail})',
        nl: 'deze kon niet worden gecontroleerd ({detail})',
        fr: "elle n'a pas pu être vérifiée ({detail})",
        it: 'non è stato possibile verificarla ({detail})',
        es: 'no se pudo comprobar ({detail})',
        pl: 'nie udało się jej sprawdzić ({detail})',
        uk: 'її не вдалося перевірити ({detail})',
        'zh-cn': '无法校验它（{detail}）',
    },
};

function cut(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * A date in the format of a language
 *
 * @param ms the time
 * @param lang the language
 */
function formatDate(ms: number, lang: Languages): string {
    const date = new Date(ms);
    try {
        return date.toLocaleDateString(lang === 'zh-cn' ? 'zh-CN' : lang, { timeZone: 'UTC' });
    } catch {
        return date.toISOString().substring(0, 10);
    }
}

/**
 * Put the values into the placeholders of a text, `{name}`. A `{detail}` without a value is left out with its
 * brackets; the values are taken as they are, also with `$` in them.
 *
 * @param text the text with placeholders
 * @param values the values, by name
 */
function fill(text: string, values: Record<string, string | undefined>): string {
    if (!values.detail) {
        text = text.replace(/\s*[(（]\{detail\}[)）]/, '');
    }
    return text.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
}

/**
 * A text in all languages with the values filled in
 *
 * @param texts the text in all languages
 * @param values the values
 * @param values.date a time in ms, formatted for each language
 * @param values.reason a text in all languages, with placeholders of its own
 * @param values.detail a text from outside, in English: an error, an answer of a server
 * @param values.adapter the name of an adapter
 * @param values.host the name of a host
 * @param values.file a file in the file storage
 */
function compose(
    texts: Texts,
    values: { date?: number; reason?: Texts; detail?: string; adapter?: string; host?: string; file?: string },
): Texts {
    const result = {} as Texts;
    const detail = values.detail ? cut(values.detail.trim(), MAX_DETAIL) : undefined;
    for (const lang of LANGUAGES) {
        const filled: Record<string, string | undefined> = {
            date: values.date === undefined ? undefined : formatDate(values.date, lang),
            detail,
            adapter: values.adapter,
            host: values.host,
            file: values.file,
        };
        // the reason has placeholders of its own, e.g. the date
        filled.reason = values.reason ? fill(values.reason[lang], filled) : undefined;
        result[lang] = fill(texts[lang], filled);
    }
    return result;
}

/**
 * The end of a license, or null if it does not end
 *
 * @param decoded the content of the license: `expires` in seconds (the license itself), or `valid_till` (the list of
 *   the license manager, `0000-00-00 00:00:00` for never)
 * @returns the end in ms
 */
export function licenseEnd(decoded: { expires?: unknown; valid_till?: unknown } | null | undefined): number | null {
    const expires = Number(decoded?.expires);
    if (Number.isFinite(expires) && expires > 0) {
        return expires * 1000;
    }
    const validTill = decoded?.valid_till;
    if (typeof validTill === 'string' && validTill && !validTill.startsWith('0000')) {
        const end = new Date(validTill).getTime();
        return Number.isFinite(end) && end > 0 ? end : null;
    }
    return null;
}

/**
 * The texts of a license that is not valid
 *
 * @param texts the sentence with `{reason}`
 * @param problem what is wrong
 * @param adapter the name of the adapter, for `{adapter}`
 */
function licenseMessage(texts: Texts, problem: LicenseProblem, adapter?: string): Texts {
    return compose(texts, {
        reason: REASONS[problem.reason] || REASONS.notVerified,
        detail: problem.reason === 'expired' ? undefined : problem.detail,
        date: problem.reason === 'expired' ? problem.end : undefined,
        adapter,
    });
}

/**
 * The findings of the adapter now
 *
 * @param input what the adapter knows
 * @param now the current time, in ms
 */
export function healthFindings(input: HealthInput, now: number = Date.now()): HealthFinding[] {
    const findings: HealthFinding[] = [];

    let license = input.license;
    // the license was valid at the start and has ended since: the next start finds it not valid
    if (!license && input.licenseEnd && input.licenseEnd <= now) {
        license = { reason: 'expired', end: input.licenseEnd };
    }
    if (license) {
        findings.push({
            check: 'licenseInvalid',
            severity: 'error',
            lens: 'config',
            title: TITLES.licenseInvalid,
            message: licenseMessage(MESSAGES.licenseInvalid, license),
            // the license is entered and checked in the settings of the instance, admin links there without a link
            link: NEW_LICENSE_NEEDED.includes(license.reason) ? LICENSE_PAGE : undefined,
        });
    } else if (input.licenseEnd && input.licenseEnd - now <= LICENSE_WARN_MS) {
        findings.push({
            check: 'licenseExpiring',
            severity: 'warning',
            lens: 'config',
            title: TITLES.licenseExpiring,
            message: compose(MESSAGES.licenseExpiring, { date: input.licenseEnd }),
            link: LICENSE_PAGE,
        });
    }

    if (input.uploadError) {
        findings.push({
            check: 'widgetFilesMissing',
            severity: 'error',
            lens: 'running',
            title: TITLES.widgetFilesMissing,
            message: compose(MESSAGES.uploadFailed, { detail: input.uploadError }),
        });
    } else if (input.missingWidgetFile) {
        findings.push({
            check: 'widgetFilesMissing',
            severity: 'error',
            lens: 'running',
            subject: input.missingWidgetFile,
            title: TITLES.widgetFilesMissing,
            message: compose(MESSAGES.fileMissing, { file: input.missingWidgetFile }),
        });
    }
    for (const remote of input.remoteWidgets || []) {
        findings.push({
            check: 'widgetFilesMissing',
            severity: 'error',
            lens: 'running',
            subject: remote.adapter,
            title: TITLES.widgetFilesMissing,
            message: compose(MESSAGES.fetchFailed, {
                adapter: remote.adapter,
                host: remote.host,
                detail: remote.error,
            }),
        });
    }

    for (const { adapter, problem } of input.widgetLicenses || []) {
        findings.push({
            check: 'widgetLicenseInvalid',
            severity: 'warning',
            lens: 'config',
            subject: adapter,
            title: TITLES.widgetLicenseInvalid,
            message: licenseMessage(MESSAGES.widgetLicenseInvalid, problem, adapter),
            // the license of a widget set is entered in the settings of its adapter
            link: `#tab-instances/config/system.adapter.${adapter}.0`,
        });
    }

    return findings;
}
