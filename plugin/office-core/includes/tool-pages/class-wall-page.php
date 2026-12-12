<?php
/**
 * Страница «Стена»: универсальная страница-конструктор. Поля и фильтры настраивает владелица, данные — карточки.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

use Office\Core\Db;
use Office\Core\Sanitizer;
use Office\Core\Schema;
use Office\Core\Text;
use Office\Core\Tool_Page;
use Office\Core\Tools;
use Office\Core\Wall_Markdown;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Данные лежат значениями страницы (tool_values), ключ => строка; схема базы не менялась. Ключи:
 *   cfg.title — название страницы (до 120); cfg.tab — название вкладки (до 30); cfg.icon — значок из Tools::ICONS;
 *   cfg.group — id поля группировки по умолчанию (поле «Выбор», «Теги» или «Галочка»);
 *   field.<id> — поле, JSON {n название ≤40, y тип, o порядок, f фильтр 0|1 («Выбор», «Теги», «Число», «Галочка»), k «видно на свёрнутой» 0|1,
 *   v значения списка [{i id, n название ≤40, c цвет из COLORS}] (только «Выбор» и «Теги»)};
 *   card.<id> — карточка, JSON {t название ≤120, f избранное 0|1, p закреплено (ключа нет, пока не закреплена; только 1), o порядок, c создана, m изменена (ГГГГ-ММ-ДДTЧЧ:ММ:ССZ),
 *   и значения полей по роду: x {поле: строка} (короткий текст, ссылка, дата, id значения «Выбора»), h {поле: HTML} (длинный текст,
 *   очищается как «Общий список»), n {поле: число-строка}, b {поле: 1} (галочка), g {поле: [id значений]} (теги)}.
 * Род значения задаёт тип поля (kind_of): HTML бывает только в h и всегда очищается, поэтому сырого HTML в других местах нет.
 * Идентификаторы создаёт сервер (a–z, 0–9, 4–16 знаков). Предел: 500 карточек.
 * Согласованность (значение есть только у существующего поля своего рода, значение списка — из списка поля) проверяет
 * check_write_for по итоговому состоянию на каждой записи, в том числе через общую запись значений и импорт.
 */
class Wall_Page extends Tool_Page {

	/**
	 * Пределы страницы. VALUE_MAX — предел одного значения (JSON карточки); HTML_MAX — предел одного поля «текст с редактором» после очистки (технический потолок от перегрузки, не пользовательский лимит); столбец значений — mediumtext (схема 35).
	 */
	public const VALUE_MAX    = 400000;
	public const CARDS_MAX    = 500;
	public const TITLE_MAX    = 120;
	public const TAB_MAX      = 30;
	public const NAME_MAX     = 40;
	public const TEXT_MAX     = 300;
	public const LINK_MAX     = 500;
	public const HTML_MAX     = 200000;
	public const PROMPT_MAX   = 20000;
	public const FIELD_NAME   = 40;
	public const DATE_MIN     = '1900-01-01';
	public const DATE_MAX     = '2100-12-31';
	public const SELECT_TYPES = array( 'select', 'tags' );
	public const FILTER_TYPES = array( 'select', 'tags', 'number', 'check' );

	/**
	 * Типы полей => род значения в карточке.
	 */
	public const TYPES = array(
		'text'   => 'x',
		'long'   => 'h',
		'prompt' => 'r',
		'select' => 'x',
		'tags'   => 'g',
		'link'   => 'x',
		'date'   => 'x',
		'number' => 'n',
		'check'  => 'b',
	);

	/**
	 * Цвета значений «Выбора»: токены темы (--pj-1…--pj-6, --accent, --amber, --green, --red, --ink-3) и три смеси токенов (rose, sky, olive); других цветов нет.
	 */
	public const COLORS = array( 'pj-1', 'pj-2', 'pj-3', 'pj-4', 'pj-5', 'pj-6', 'accent', 'amber', 'green', 'red', 'ink-3', 'rose', 'sky', 'olive' );

	/**
	 * Названия цветов в окне настройки и в выгрузке (токен => слово).
	 */
	public const COLOR_NAMES = array(
		'pj-1'  => 'Терракотовый',
		'pj-2'  => 'Синий',
		'pj-3'  => 'Зелёный',
		'pj-4'  => 'Охра',
		'pj-5'  => 'Сиреневый',
		'pj-6'  => 'Бирюзовый',
		'accent' => 'Акцент',
		'amber' => 'Янтарный',
		'green' => 'Мятный',
		'red'   => 'Красный',
		'ink-3' => 'Серый',
		'rose'  => 'Розовый',
		'sky'   => 'Голубой',
		'olive' => 'Оливковый',
	);

	/**
	 * Ключи страниц этого вида в реестре Tools.
	 */
	public const KEYS = array( 'wall', 'wall-2' );

	/**
	 * Ключ страницы.
	 */
	private string $custom_key = '';

	public function __construct( string $key = '' ) {
		$this->custom_key = $key;
	}

	public function key(): string {
		return '' !== $this->custom_key ? $this->custom_key : 'wall';
	}

	/**
	 * Файл выгрузки не больше значений страницы, поэтому всё, что влезло на страницу (до 500 карточек), можно импортировать одним файлом.
	 */
	public function import_max(): int {
		return Tools::PAGE_CHARS;
	}

	/**
	 * Название вкладки.
	 */
	public function title(): string {
		return 'Стена';
	}

	/**
	 * Пояснение в настройках.
	 */
	public function note(): string {
		return 'Карточки с полями: фильтры, группировка, избранное';
	}

	/**
	 * Значок.
	 */
	public function icon(): string {
		return 'reference';
	}

	/**
	 * Ключ: [семейство, id]. null — не подходит.
	 *
	 * @param string $key Ключ.
	 * @return array{0:string,1:string}|null
	 */
	public static function split_key( string $key ): ?array {
		if ( 1 === preg_match( '/^cfg\.(title|tab|icon|group)\z/D', $key, $m ) ) {
			return array( 'cfg', $m[1] );
		}
		if ( 1 === preg_match( '/^(field|card)\.([a-z0-9]{4,16})\z/D', $key, $m ) ) {
			return array( $m[1], $m[2] );
		}
		return null;
	}

	/**
	 * Подходит ли ключ.
	 *
	 * @param string $key Ключ.
	 */
	public function valid_key( string $key ): bool {
		return null !== self::split_key( $key );
	}

	/**
	 * Подходит ли идентификатор.
	 *
	 * @param mixed $id Идентификатор.
	 */
	public static function id_ok( $id ): bool {
		return is_string( $id ) && 1 === preg_match( '/^[a-z0-9]{4,16}\z/D', $id );
	}

	/**
	 * Одна строка без переносов и лишних пробелов.
	 *
	 * @param mixed $value Значение.
	 * @param int   $max   Длина, до которой обрезать.
	 */
	public static function line( $value, int $max ): string {
		return mb_substr( trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( is_string( $value ) ? $value : '' ) ) ), 0, $max );
	}

	/**
	 * Целое от $min до $max из числа или строки из цифр; иначе null.
	 *
	 * @param mixed $value Значение.
	 * @param int   $min   Наименьшее.
	 * @param int   $max   Наибольшее.
	 */
	public static function int_in( $value, int $min, int $max ): ?int {
		if ( is_string( $value ) && 1 === preg_match( '/^-?(0|[1-9][0-9]{0,8})\z/D', $value ) ) {
			$value = (int) $value;
		}
		return is_int( $value ) && $value >= $min && $value <= $max ? $value : null;
	}

	/**
	 * Настоящая дата ГГГГ-ММ-ДД от 1900 до 2100 года.
	 *
	 * @param mixed $day Дата.
	 */
	public static function date_ok( $day ): bool {
		return is_string( $day ) && 1 === preg_match( '/^(\d{4})-(\d{2})-(\d{2})\z/D', $day, $m ) && checkdate( (int) $m[2], (int) $m[3], (int) $m[1] ) && $day >= self::DATE_MIN && $day <= self::DATE_MAX;
	}

	/**
	 * Число в каноническом виде: до 12 знаков целой части и до 4 после запятой, без лишних нулей; null — не число.
	 *
	 * @param mixed $value Число или строка.
	 */
	public static function number_norm( $value ): ?string {
		if ( is_int( $value ) ) {
			$value = (string) $value;
		} elseif ( is_float( $value ) ) {
			if ( ! is_finite( $value ) ) {
				return null;
			}
			$value = rtrim( rtrim( number_format( $value, 4, '.', '' ), '0' ), '.' );
		}
		if ( ! is_string( $value ) ) {
			return null;
		}
		$value = str_replace( ',', '.', trim( $value ) );
		if ( 1 !== preg_match( '/^(-?)(\d{1,12})(?:\.(\d{1,4}))?\z/D', $value, $m ) ) {
			return null;
		}
		$int  = ltrim( $m[2], '0' );
		$int  = '' === $int ? '0' : $int;
		$frac = rtrim( $m[3] ?? '', '0' );
		$out  = $int . ( '' !== $frac ? '.' . $frac : '' );
		return '-0' === $m[1] . $out ? '0' : $m[1] . $out;
	}

	/**
	 * Безопасная ссылка для поля «Ссылка»: только http:// и https:// (mailto и прочее не принимаются).
	 *
	 * @param mixed $url Ссылка.
	 */
	public static function link_ok( $url ): bool {
		return is_string( $url ) && Text::length( $url ) <= self::LINK_MAX && 1 === preg_match( '~^https?://~i', $url ) && null !== Tools::safe_url( $url );
	}

	/**
	 * Момент ГГГГ-ММ-ДДTЧЧ:ММ:ССZ (UTC) с 2020 года не позже послезавтра.
	 *
	 * @param mixed $stamp Момент.
	 */
	private static function stamp_ok( $stamp ): bool {
		if ( ! is_string( $stamp ) || 1 !== preg_match( '/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\dZ\z/D', $stamp, $m ) ) {
			return false;
		}
		return self::date_ok( $m[1] ) && $m[1] >= '2020-01-01' && $stamp <= gmdate( 'Y-m-d\TH:i:s\Z', time() + 172800 );
	}

	/**
	 * JSON-объект из значения.
	 *
	 * @param string $value JSON.
	 * @return array<string,mixed>|null
	 */
	public static function object( string $value ): ?array {
		$in = json_decode( $value, true, 6 );
		return is_array( $in ) && ! array_is_list( $in ) ? $in : null;
	}

	/**
	 * Каноническая JSON-строка.
	 *
	 * @param array<string,mixed> $data Данные.
	 */
	public static function encode( array $data ): string {
		return (string) wp_json_encode( $data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
	}

	/**
	 * Значение по семейству ключа.
	 *
	 * @param string $key   Ключ.
	 * @param string $value Значение.
	 * @return string|\WP_Error
	 */
	public function clean_value( string $key, string $value ) {
		$split = self::split_key( $key );
		if ( null === $split ) {
			return Db::bad( 'office_tool_key', 'Ключ не подходит этой странице.' );
		}
		switch ( $split[0] ) {
			case 'cfg':
				return $this->clean_cfg( $split[1], $value );
			case 'field':
				return $this->clean_field( $value );
		}
		return $this->clean_card( $value );
	}

	/**
	 * Название страницы, вкладки, значок, поле группировки.
	 *
	 * @param string $field title, tab, icon или group.
	 * @param string $value Значение.
	 * @return string|\WP_Error
	 */
	private function clean_cfg( string $field, string $value ) {
		if ( 'icon' === $field ) {
			return $this->clean_icon( $value );
		}
		if ( 'group' === $field ) {
			return self::id_ok( $value ) ? $value : Db::bad( 'office_tool_value', 'Группировка: неверный идентификатор поля.' );
		}
		if ( 'tab' === $field ) {
			$text = trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( $value ) ) );
			return '' !== $text ? $text : Db::bad( 'office_tool_value', 'Название вкладки не может быть пустым.' );
		}
		$text = self::line( $value, self::TITLE_MAX + 1 );
		return '' !== $text && Text::length( $text ) <= self::TITLE_MAX ? $text : Db::bad( 'office_tool_value', sprintf( 'Название страницы: от 1 до %d знаков.', self::TITLE_MAX ) );
	}

	/**
	 * Поле: каноническая JSON-строка.
	 *
	 * @param string $value JSON.
	 * @return string|\WP_Error
	 */
	private function clean_field( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Поле: неверный формат.' );
		}
		$name = self::line( $in['n'] ?? '', self::FIELD_NAME + 1 );
		$type = $in['y'] ?? '';
		$flag = self::int_in( $in['f'] ?? 0, 0, 1 );
		$card = self::int_in( $in['k'] ?? 0, 0, 1 );
		$ord  = self::int_in( $in['o'] ?? 0, 0, 99999 );
		if ( '' === $name || Text::length( $name ) > self::FIELD_NAME ) {
			return Db::bad( 'office_tool_value', sprintf( 'Поле: название от 1 до %d знаков.', self::FIELD_NAME ) );
		}
		if ( ! is_string( $type ) || ! isset( self::TYPES[ $type ] ) || null === $flag || null === $card || null === $ord ) {
			return Db::bad( 'office_tool_value', sprintf( 'Поле «%s»: неверный тип, признак или порядок.', Text::line( mb_substr( $name, 0, 40 ) ) ) );
		}
		$list = in_array( $type, self::SELECT_TYPES, true );
		if ( $flag && ! in_array( $type, self::FILTER_TYPES, true ) ) {
			return Db::bad( 'office_tool_value', 'Фильтром может быть только поле «Выбор», «Теги», «Число» или «Галочка».' );
		}
		$out = array(
			'n' => $name,
			'y' => $type,
			'o' => $ord,
			'f' => $flag,
			'k' => $card,
		);
		if ( $list ) {
			$options = self::clean_options( $in['v'] ?? array(), $name, 'tags' === $type );
			if ( is_wp_error( $options ) ) {
				return $options;
			}
			$out['v'] = $options;
		}
		return self::encode( $out );
	}

	/**
	 * Значения списка: у каждого id, название (без повторов) и цвет из белого списка.
	 *
	 * @param mixed  $list  Список.
	 * @param string $field Название поля для сообщения.
	 * @param bool   $plain Поле «Теги»: цвета нет, любой пришедший цвет заменяется на серый.
	 * @return list<array{i:string,n:string,c:string}>|\WP_Error
	 */
	private static function clean_options( $list, string $field, bool $plain = false ) {
		if ( ! is_array( $list ) || ! array_is_list( $list ) ) {
			return Db::bad( 'office_tool_value', sprintf( 'Поле «%s»: значения списка — список.', $field ) );
		}
		$out   = array();
		$ids   = array();
		$names = array();
		foreach ( $list as $opt ) {
			if ( ! is_array( $opt ) ) {
				return Db::bad( 'office_tool_value', sprintf( 'Поле «%s»: значение списка — объект.', $field ) );
			}
			$id    = $opt['i'] ?? null;
			$name  = self::line( $opt['n'] ?? '', self::NAME_MAX + 1 );
			$color = $plain ? 'ink-3' : ( $opt['c'] ?? 'ink-3' );
			if ( ! self::id_ok( $id ) || isset( $ids[ $id ] ) ) {
				return Db::bad( 'office_tool_value', sprintf( 'Поле «%s»: у значения списка неверный или повторяющийся идентификатор.', $field ) );
			}
			if ( '' === $name || Text::length( $name ) > self::NAME_MAX ) {
				return Db::bad( 'office_tool_value', sprintf( 'Значение списка: название от 1 до %d знаков.', self::NAME_MAX ) );
			}
			if ( isset( $names[ mb_strtolower( $name ) ] ) ) {
				return Db::bad( 'office_tool_value', sprintf( 'Значение «%s» повторяется.', $name ) );
			}
			if ( ! is_string( $color ) || ! in_array( $color, self::COLORS, true ) ) {
				return Db::bad( 'office_tool_value', 'Цвет значения: только из палитры страницы.' );
			}
			$ids[ $id ]                    = true;
			$names[ mb_strtolower( $name ) ] = true;
			$out[]                         = array(
				'i' => $id,
				'n' => $name,
				'c' => $color,
			);
		}
		return $out;
	}

	/**
	 * Карточка: каноническая JSON-строка. Без знания полей: роды значений проверяются по форме, HTML очищается всегда;
	 * соответствие полям проверяет check_write_for.
	 *
	 * @param string $value JSON.
	 * @return string|\WP_Error
	 */
	private function clean_card( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Карточка: неверный формат.' );
		}
		$title = self::line( $in['t'] ?? '', self::TITLE_MAX + 1 );
		if ( '' === $title || Text::length( $title ) > self::TITLE_MAX ) {
			return Db::bad( 'office_tool_value', sprintf( 'Карточка: название от 1 до %d знаков.', self::TITLE_MAX ) );
		}
		$fav   = self::int_in( $in['f'] ?? 0, 0, 1 );
		$pin   = self::int_in( $in['p'] ?? 0, 0, 1 );
		$order = self::int_in( $in['o'] ?? 0, -99999, 99999 );
		if ( null === $fav || null === $pin || null === $order ) {
			return Db::bad( 'office_tool_value', 'Карточка: избранное и закрепление — 0 или 1, порядок — целое число от −99999 до 99999.' );
		}
		$created  = $in['c'] ?? null;
		$modified = $in['m'] ?? null;
		if ( ! self::stamp_ok( $created ) || ! self::stamp_ok( $modified ) || $modified < $created ) {
			return Db::bad( 'office_tool_value', 'Карточка: даты создания и изменения — настоящие, изменена не раньше, чем создана.' );
		}
		$out   = array(
			't' => $title,
			'f' => $fav,
			'o' => $order,
			'c' => $created,
			'm' => $modified,
		);
		if ( $pin ) {
			$out['p'] = 1;
		}
		foreach ( array( 'x', 'h', 'r', 'n', 'b', 'g' ) as $kind ) {
			if ( ! isset( $in[ $kind ] ) || array() === $in[ $kind ] ) {
				continue;
			}
			if ( ! is_array( $in[ $kind ] ) || array_is_list( $in[ $kind ] ) ) {
				return Db::bad( 'office_tool_value', 'Карточка: значения полей — объект «поле: значение».' );
			}
			$map = array();
			foreach ( $in[ $kind ] as $fid => $raw ) {
				$fid = (string) $fid;
				if ( ! self::id_ok( $fid ) ) {
					return Db::bad( 'office_tool_value', 'Карточка: неверный идентификатор поля.' );
				}
				$one = self::clean_kind( $kind, $raw );
				if ( is_wp_error( $one ) ) {
					return $one;
				}
				if ( null !== $one ) {
					$map[ $fid ] = $one;
				}
			}
			if ( $map ) {
				ksort( $map );
				$out[ $kind ] = $map;
			}
		}
		$json = self::encode( $out );
		return Text::length( $json ) <= self::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Карточка слишком длинная: сократи тексты.' );
	}

	/**
	 * Одно значение карточки по роду; null — пусто (не хранится).
	 *
	 * @param string $kind x, h, n, b или g.
	 * @param mixed  $raw  Значение.
	 * @return string|int|list<string>|null|\WP_Error
	 */
	private static function clean_kind( string $kind, $raw ) {
		switch ( $kind ) {
			case 'x':
				if ( ! is_string( $raw ) ) {
					return Db::bad( 'office_tool_value', 'Карточка: текстовое значение должно быть строкой.' );
				}
				$text = '' === $raw ? '' : self::line( $raw, self::LINK_MAX + 1 );
				if ( Text::length( $text ) > self::LINK_MAX ) {
					return Db::bad( 'office_tool_value', sprintf( 'Карточка: значение не длиннее %d знаков.', self::LINK_MAX ) );
				}
				return '' === $text ? null : $text;
			case 'h':
				if ( ! is_string( $raw ) ) {
					return Db::bad( 'office_tool_value', 'Карточка: длинный текст должен быть строкой.' );
				}
				$html = Sanitizer::clean( $raw, false, true, true );
				if ( Sanitizer::is_blank( $html ) ) {
					return null;
				}
				return Text::length( $html ) <= self::HTML_MAX ? $html : Db::bad( 'office_tool_value', sprintf( 'Длинный текст после очистки не длиннее %d знаков.', self::HTML_MAX ) );
			case 'r':
				if ( ! is_string( $raw ) ) {
					return Db::bad( 'office_tool_value', 'Карточка: промт должен быть строкой.' );
				}
				$text = str_replace( array( "\r\n", "\r" ), "\n", $raw );
				if ( '' === trim( $text ) ) {
					return null;
				}
				return Text::length( $text ) <= self::PROMPT_MAX ? $text : Db::bad( 'office_tool_value', sprintf( 'Промт не длиннее %d знаков.', self::PROMPT_MAX ) );
			case 'n':
				$num = self::number_norm( $raw );
				return null !== $num ? $num : Db::bad( 'office_tool_value', 'Карточка: число — до 12 знаков целой части и до 4 после запятой.' );
			case 'b':
				return 1 === $raw || true === $raw || '1' === $raw ? 1 : ( 0 === $raw || false === $raw || '0' === $raw ? null : Db::bad( 'office_tool_value', 'Карточка: галочка — 0 или 1.' ) );
		}
		if ( ! is_array( $raw ) || ! array_is_list( $raw ) ) {
			return Db::bad( 'office_tool_value', 'Карточка: теги — список.' );
		}
		$ids = array();
		foreach ( $raw as $id ) {
			if ( ! self::id_ok( $id ) ) {
				return Db::bad( 'office_tool_value', 'Карточка: у тега неверный идентификатор.' );
			}
			$ids[ $id ] = true;
		}
		return $ids ? array_keys( $ids ) : null;
	}

	/**
	 * Поля страницы из значений: id => объект поля (после clean_field).
	 *
	 * @param array<string,string> $values Значения страницы.
	 * @return array<string,array<string,mixed>>
	 */
	public static function fields_of( array $values ): array {
		$out = array();
		foreach ( $values as $key => $value ) {
			$split = self::split_key( (string) $key );
			if ( $split && 'field' === $split[0] && is_array( $f = self::object( (string) $value ) ) ) {
				$out[ $split[1] ] = $f;
			}
		}
		return $out;
	}

	/**
	 * Проверка значений карточки по полям: поле есть, род и тип совпадают, значение списка — из списка поля.
	 *
	 * @param array<string,mixed>               $card   Карточка (JSON после clean_card).
	 * @param array<string,array<string,mixed>> $fields Поля.
	 * @param string                            $id     Id карточки для сообщения.
	 */
	public static function check_card( array $card, array $fields, string $id ): ?\WP_Error {
		foreach ( array( 'x', 'h', 'r', 'n', 'b', 'g' ) as $kind ) {
			foreach ( (array) ( $card[ $kind ] ?? array() ) as $fid => $val ) {
				$field = $fields[ (string) $fid ] ?? null;
				if ( ! $field ) {
					return Db::bad( 'office_wall_orphan', sprintf( 'Карточка «%s»: значение поля, которого нет. Обнови страницу.', Text::line( mb_substr( (string) ( $card['t'] ?? $id ), 0, 40 ) ) ) );
				}
				$type = (string) ( $field['y'] ?? '' );
				if ( ( self::TYPES[ $type ] ?? '' ) !== $kind ) {
					return Db::bad( 'office_wall_type', sprintf( 'Поле «%s»: значение не подходит типу поля.', Text::line( mb_substr( (string) ( $field['n'] ?? '' ), 0, 40 ) ) ) );
				}
				$bad = self::check_typed( $type, $field, $val );
				if ( $bad ) {
					return Db::bad( 'office_wall_value', sprintf( 'Поле «%s»: %s', Text::line( mb_substr( (string) ( $field['n'] ?? '' ), 0, 40 ) ), $bad ) );
				}
			}
		}
		return null;
	}

	/**
	 * Проверка значения по типу; текст ошибки или null.
	 *
	 * @param string              $type  Тип поля.
	 * @param array<string,mixed> $field Поле.
	 * @param mixed               $val   Значение.
	 */
	private static function check_typed( string $type, array $field, $val ): ?string {
		$ids = array_column( (array) ( $field['v'] ?? array() ), 'i' );
		switch ( $type ) {
			case 'text':
				return is_string( $val ) && Text::length( $val ) <= self::TEXT_MAX ? null : sprintf( 'не длиннее %d знаков.', self::TEXT_MAX );
			case 'prompt':
				return is_string( $val ) && Text::length( $val ) <= self::PROMPT_MAX ? null : sprintf( 'не длиннее %d знаков.', self::PROMPT_MAX );
			case 'link':
				return self::link_ok( $val ) ? null : 'допустимы только ссылки http:// и https://.';
			case 'date':
				return self::date_ok( $val ) ? null : 'нужна настоящая дата ГГГГ-ММ-ДД.';
			case 'select':
				return is_string( $val ) && in_array( $val, $ids, true ) ? null : 'значения нет в списке поля.';
			case 'tags':
				return is_array( $val ) && ! array_diff( $val, $ids ) ? null : 'тега нет в списке поля.';
		}
		return null;
	}

	/**
	 * Пределы и целостность итогового состояния страницы. Поля и значения берутся из базы (внутри транзакции записи), поверх них
	 * накладывается пакет. Проверяется: до 16 полей и 5 фильтров, до 500 карточек, группировка ссылается на поле «Выбор», «Теги» или
	 * «Галочка»; все значения записываемых карточек подходят полям. Если пакет трогает поля, перепроверяются все карточки: смену типа
	 * или удаление значения списка с данными карточек владелица делает через маршруты «Стены» (с подтверждением и очисткой карточек
	 * в этом же пакете), общая запись такое не пропустит.
	 *
	 * @param array{id:int,project_id:int} $inst   Страница проекта.
	 * @param array<string,?string>        $writes Что пишется (null — удалить).
	 * @param list<string>                 $stored Ключи, которые уже есть на странице.
	 */
	public function check_write_for( array $inst, array $writes, array $stored ): ?\WP_Error {
		global $wpdb;
		$table  = Schema::table( 'tool_values' );
		$final  = array_fill_keys( array_map( 'strval', $stored ), true );
		$fields_touched = false;
		foreach ( $writes as $key => $value ) {
			$key = (string) $key;
			if ( null === $value ) {
				unset( $final[ $key ] );
			} else {
				$final[ $key ] = true;
			}
			$split = self::split_key( $key );
			if ( $split && 'field' === $split[0] ) {
				$fields_touched = true;
			}
		}
		$cards = 0;
		foreach ( array_keys( $final ) as $key ) {
			$split = self::split_key( (string) $key );
			if ( $split && 'card' === $split[0] ) {
				++$cards;
			}
		}
		if ( $cards > self::CARDS_MAX ) {
			return Db::bad( 'office_tool_full', sprintf( 'Карточек не больше %d.', self::CARDS_MAX ) );
		}

		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT field_key, value FROM $table WHERE page_id = %d AND ( field_key LIKE 'field.%%' OR field_key = 'cfg.group' )", $inst['id'] ), ARRAY_A );
		$base = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$base[ (string) $row['field_key'] ] = (string) $row['value'];
		}
		foreach ( $writes as $key => $value ) {
			if ( null === $value ) {
				unset( $base[ (string) $key ] );
			} elseif ( 0 === strpos( (string) $key, 'field.' ) || 'cfg.group' === $key ) {
				$base[ (string) $key ] = $value;
			}
		}
		$fields  = self::fields_of( $base );
		$titles = array();
		foreach ( $fields as $f ) {
			$low = mb_strtolower( (string) ( $f['n'] ?? '' ) );
			if ( isset( $titles[ $low ] ) ) {
				return Db::bad( 'office_wall_dupe', sprintf( 'Поле «%s» уже есть: названия полей не повторяются.', Text::line( mb_substr( (string) $f['n'], 0, 40 ) ) ) );
			}
			$titles[ $low ] = true;
		}
		if ( isset( $base['cfg.group'] ) ) {
			$group = $fields[ $base['cfg.group'] ] ?? null;
			if ( ! $group || ! in_array( (string) ( $group['y'] ?? '' ), array( 'select', 'tags', 'check' ), true ) ) {
				return Db::bad( 'office_wall_group', 'Группировка: только по полю «Выбор», «Теги» или «Галочка».' );
			}
		}

		$check = array();
		if ( $fields_touched ) {
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT field_key, value FROM $table WHERE page_id = %d AND field_key LIKE 'card.%%'", $inst['id'] ), ARRAY_A );
			foreach ( $rows ? $rows : array() as $row ) {
				$check[ (string) $row['field_key'] ] = (string) $row['value'];
			}
		}
		foreach ( $writes as $key => $value ) {
			$split = self::split_key( (string) $key );
			if ( $split && 'card' === $split[0] ) {
				if ( null === $value ) {
					unset( $check[ (string) $key ] );
				} else {
					$check[ (string) $key ] = $value;
				}
			}
		}
		foreach ( $check as $key => $json ) {
			$card = self::object( $json );
			if ( null === $card ) {
				continue;
			}
			$bad = self::check_card( $card, $fields, (string) substr( $key, 5 ) );
			if ( $bad ) {
				return $bad;
			}
		}
		return null;
	}

	/**
	 * Выгрузка в Markdown (формат «Стена 1», см. Wall_Markdown).
	 *
	 * @param array<string,string> $values  Значения страницы.
	 * @param array<string,mixed>  $project Проект (id, title).
	 */
	public function export( array $values, array $project ): string {
		return Wall_Markdown::export( $values, ( $values['cfg.title'] ?? $this->title() ) . ': ' . $project['title'] );
	}

	/**
	 * Копия перед «Заменить»: заменяемые карточки и настройки, поля страницы целиком (карточки ссылаются на них по названию).
	 * Поля, которые импорт заменил, берутся из старых значений, остальные — с самой страницы.
	 *
	 * @param array<string,string> $old     Старые значения заменяемых полей.
	 * @param array<string,mixed>  $project Проект (id, title).
	 */
	public function backup( array $old, array $project ): string {
		$live = array();
		$inst = Tools::instance( (int) ( $project['id'] ?? 0 ), $this->key() );
		foreach ( $inst ? Tools::values( $inst )['values'] : array() as $key => $value ) {
			if ( 0 === strpos( (string) $key, 'field.' ) ) {
				$live[ (string) $key ] = (string) $value;
			}
		}
		return $this->export( $old + $live, $project );
	}

	/**
	 * Разбор Markdown для импорта: ключи field.*, card.*, cfg.* (карточки и значения узнаются по номерам, без номера — по названию).
	 *
	 * @param string $markdown Текст.
	 * @return array{values:array<string,string>,errors:list<string>,warnings:list<string>}
	 */
	public function parse( string $markdown ): array {
		return Wall_Markdown::parse( $markdown );
	}

	/**
	 * Предпросмотр импорта: подпись и значение словами.
	 *
	 * @param string $key   Ключ.
	 * @param string $value Значение.
	 * @return array{0:string,1:string}
	 */
	public function describe( string $key, string $value ): array {
		$split = self::split_key( $key );
		if ( null === $split ) {
			return array( $key, $value );
		}
		$data = self::object( $value ) ?? array();
		switch ( $split[0] ) {
			case 'cfg':
				$labels = array(
					'title' => 'Название страницы',
					'tab'   => 'Название вкладки',
					'icon'  => 'Значок вкладки',
					'group' => 'Группировка по умолчанию',
				);
				return array( $labels[ $split[1] ], $value );
			case 'field':
				return array( 'Поле', trim( ( $data['n'] ?? '' ) . ' (' . mb_strtolower( Wall_Markdown::KINDS[ $data['y'] ?? '' ] ?? '' ) . ')' ) );
		}
		return array( 'Карточка', trim( (string) ( $data['t'] ?? '' ) . ( ! empty( $data['f'] ) ? ' (избранная)' : '' ) . ( ! empty( $data['p'] ) ? ' (закреплена)' : '' ) ) );
	}

	/**
	 * Предпросмотр отличий при импорте: показывает, какие именно поля/свойства отличаются.
	 *
	 * @param string               $key     Ключ.
	 * @param string               $old     Текущее значение.
	 * @param string               $new     Новое значение.
	 * @param array<string,string> $context Контекст значений (для названий полей и значений списков).
	 * @return array{0:string,1:string,2:string}
	 */
	public function describe_diff( string $key, string $old, string $new, array $context = array() ): array {
		$split = self::split_key( $key );
		if ( null === $split ) {
			return parent::describe_diff( $key, $old, $new, $context );
		}
		$fields = self::fields_of( $context );
		if ( 'cfg' === $split[0] ) {
			$label = $this->describe( $key, $new )[0];
			if ( 'group' === $split[1] ) {
				return array(
					$label,
					(string) ( $fields[ $old ]['n'] ?? $old ),
					(string) ( $fields[ $new ]['n'] ?? $new ),
				);
			}
			return array( $label, $old, $new );
		}
		$od = self::object( $old ) ?? array();
		$nd = self::object( $new ) ?? array();
		if ( 'field' === $split[0] ) {
			$title = (string) ( $nd['n'] ?? $od['n'] ?? $split[1] );
			$op    = array();
			$np    = array();
			$add   = static function ( string $lbl, string $ov, string $nv ) use ( &$op, &$np ): void {
				if ( $ov !== $nv ) {
					$op[] = $lbl . ': ' . $ov;
					$np[] = $lbl . ': ' . $nv;
				}
			};
			$add( 'название', (string) ( $od['n'] ?? '' ), (string) ( $nd['n'] ?? '' ) );
			$add( 'вид', mb_strtolower( Wall_Markdown::KINDS[ $od['y'] ?? '' ] ?? (string) ( $od['y'] ?? '' ) ), mb_strtolower( Wall_Markdown::KINDS[ $nd['y'] ?? '' ] ?? (string) ( $nd['y'] ?? '' ) ) );
			$add( 'порядок', (string) (int) ( $od['o'] ?? 0 ), (string) (int) ( $nd['o'] ?? 0 ) );
			$add( 'фильтр', ! empty( $od['f'] ) ? 'да' : 'нет', ! empty( $nd['f'] ) ? 'да' : 'нет' );
			$add( 'на карточке', ! empty( $od['k'] ) ? 'да' : 'нет', ! empty( $nd['k'] ) ? 'да' : 'нет' );
			$fmt_opts = static fn( array $d ): string => implode(
				', ',
				array_map(
					static fn( $o ) => (string) ( $o['n'] ?? '' ) . ' (' . ( self::COLOR_NAMES[ $o['c'] ?? '' ] ?? (string) ( $o['c'] ?? '' ) ) . ')',
					(array) ( $d['v'] ?? array() )
				)
			) ?: '—';
			if ( ( $od['v'] ?? array() ) !== ( $nd['v'] ?? array() ) ) {
				$add( 'значения', $fmt_opts( $od ), $fmt_opts( $nd ) );
			}
			return array(
				'Поле «' . $title . '»',
				$op ? implode( '; ', $op ) : $this->describe( $key, $old )[1],
				$np ? implode( '; ', $np ) : $this->describe( $key, $new )[1],
			);
		}
		$title = (string) ( $nd['t'] ?? $od['t'] ?? $split[1] );
		$op    = array();
		$np    = array();
		$add   = static function ( string $lbl, string $ov, string $nv ) use ( &$op, &$np ): void {
			if ( $ov !== $nv ) {
				$op[] = $lbl . ': ' . $ov;
				$np[] = $lbl . ': ' . $nv;
			}
		};
		$add( 'название', (string) ( $od['t'] ?? '' ), (string) ( $nd['t'] ?? '' ) );
		$add( 'избранная', ! empty( $od['f'] ) ? 'да' : 'нет', ! empty( $nd['f'] ) ? 'да' : 'нет' );
		$add( 'закреплена', ! empty( $od['p'] ) ? 'да' : 'нет', ! empty( $nd['p'] ) ? 'да' : 'нет' );
		$add( 'порядок', (string) (int) ( $od['o'] ?? 0 ), (string) (int) ( $nd['o'] ?? 0 ) );

		$all_fids = array();
		foreach ( array( 'x', 'h', 'r', 'n', 'b', 'g' ) as $k ) {
			foreach ( array_keys( (array) ( $od[ $k ] ?? array() ) ) as $fid ) {
				$all_fids[ (string) $fid ] = true;
			}
			foreach ( array_keys( (array) ( $nd[ $k ] ?? array() ) ) as $fid ) {
				$all_fids[ (string) $fid ] = true;
			}
		}
		$ordered_fids = array_keys( $fields );
		foreach ( array_keys( $all_fids ) as $fid ) {
			if ( ! in_array( $fid, $ordered_fids, true ) ) {
				$ordered_fids[] = $fid;
			}
		}
		$val_of = static function ( array $card, string $fid, ?array $field ): string {
			$raw = null;
			foreach ( array( 'x', 'h', 'r', 'n', 'b', 'g' ) as $k ) {
				if ( isset( $card[ $k ][ $fid ] ) ) {
					$raw = $card[ $k ][ $fid ];
					break;
				}
			}
			if ( null === $raw ) {
				return '—';
			}
			$type = (string) ( $field['y'] ?? '' );
			if ( 'b' === $type || 1 === $raw ) {
				if ( isset( $card['b'][ $fid ] ) ) {
					return 'да';
				}
			}
			if ( 'select' === $type && is_string( $raw ) ) {
				foreach ( (array) ( $field['v'] ?? array() ) as $o ) {
					if ( ( $o['i'] ?? '' ) === $raw ) {
						return (string) $o['n'];
					}
				}
				return $raw;
			}
			if ( ( 'tags' === $type || is_array( $raw ) ) && is_array( $raw ) ) {
				$names = array();
				foreach ( (array) ( $field['v'] ?? array() ) as $o ) {
					$names[ (string) ( $o['i'] ?? '' ) ] = (string) ( $o['n'] ?? '' );
				}
				return implode( ', ', array_map( static fn( $id ) => $names[ (string) $id ] ?? (string) $id, $raw ) ) ?: '—';
			}
			if ( 'long' === $type || isset( $card['h'][ $fid ] ) ) {
				$plain = Text::line( html_entity_decode( wp_strip_all_tags( (string) $raw ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
				return mb_strlen( $plain ) > 80 ? mb_substr( $plain, 0, 79 ) . '…' : ( '' === $plain ? '—' : $plain );
			}
			$s = Text::line( (string) $raw );
			return mb_strlen( $s ) > 80 ? mb_substr( $s, 0, 79 ) . '…' : $s;
		};
		foreach ( $ordered_fids as $fid ) {
			if ( ! isset( $all_fids[ $fid ] ) ) {
				continue;
			}
			$f   = $fields[ $fid ] ?? null;
			$lbl = (string) ( $f['n'] ?? $fid );
			$ov  = $val_of( $od, $fid, $f );
			$nv  = $val_of( $nd, $fid, $f );
			if ( $ov !== $nv ) {
				$op[] = $lbl . ': ' . $ov;
				$np[] = $lbl . ': ' . $nv;
			}
		}
		if ( ! $op ) {
			$add( 'создана', (string) ( $od['c'] ?? '' ), (string) ( $nd['c'] ?? '' ) );
			$add( 'изменена', (string) ( $od['m'] ?? '' ), (string) ( $nd['m'] ?? '' ) );
		}
		return array(
			'Карточка «' . $title . '»',
			$op ? implode( '; ', $op ) : $this->describe( $key, $old )[1],
			$np ? implode( '; ', $np ) : $this->describe( $key, $new )[1],
		);
	}
}
