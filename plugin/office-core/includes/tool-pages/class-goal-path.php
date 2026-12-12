<?php
/**
 * Страница «Путь к цели»: общий путь из этапов и шагов и несколько числовых целей со своими записями результата.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

use Office\Core\Db;
use Office\Core\Sanitizer;
use Office\Core\Step_Links;
use Office\Core\Text;
use Office\Core\Tool_Page;
use Office\Core\Tools;

defined( 'ABSPATH' ) || exit;

/**
 * Шаблон для проектов: включается в «Настройках → Страницы проекта» нужного проекта, у каждого проекта свои данные. Статичного нет,
 * всё хранится значениями страницы (tool_values), ключ => строка:
 *   cfg.title — название страницы; cfg.tab — название вкладки вместо «Путь к цели» (до 30 знаков); cfg.icon — значок вкладки из Tools::ICONS (нет поля — «checks»); cfg.start, cfg.end — общий срок плана, даты ГГГГ-ММ-ДД (нет полей — срока нет); cfg.goal — общая формулировка цели (простой текст);
 *   goal.<id> — числовая цель, JSON {n название, t число-цель, u единица, p период (m месяц, w неделя, c свои даты), s, e даты своего периода, c цвет 1–6, o порядок};
 *   stage.<id> — этап пути, JSON {t название, o порядок};
 *   step.<этап>.<id> — шаг этапа, JSON {t название, o порядок, d выполнен 0|1, x описание — HTML облегчённого редактора, необязательно, очищается как заметка; h — прежний текст шага (HTML), показывается как есть и убирается при правке шага; w и k — прежние «Зачем» и «Как» (шаг 58), при записи склеиваются в описание, дальше не хранятся};
 *   log.<цель>.<id> — запись результата «ГГГГ-ММ-ДД N»;
 *   note.<id> — заметка, JSON {t название, h описание (HTML облегчённого редактора, очищается как «Общий список»), f избранное 0|1,
 *   u срочность 0 не срочно | 1 важно | 2 срочно, g [id тегов], c создана, m изменена (ГГГГ-ММ-ДДTЧЧ:ММ:ССZ), o порядок «Вручную» −99999…99999, по умолчанию 0};
 *   tag.<id> — тег заметок, JSON {n название, c цвет 1–6, o порядок}; cfg.seed — «1», когда стартовые теги уже созданы (чтобы
 *   удалённые не возвращались).
 * Идентификаторы создаёт экран (a–z, 0–9, 4–16 знаков). Записи и шаги не живут без своей цели и этапа: сервер отклоняет запись,
 * после которой остались бы записи без цели или шаги без этапа (удалять нужно сначала записи, потом цель). Выгрузка и импорт
 * Markdown — общие по умолчанию («- ключ: значение»), значения проверяет clean_value (решение № 796).
 * У шага, который уже есть на странице, пустое описание импорт заполняет без «Заменить» (import_fill), заполненное меняет только с «Заменить» (import_replace),
 * отметку и порядок без «Заменить» не трогает (решения № 843 и 845).
 * Вторая страница в проекте — Goal_Path_Two (ключ goal-path-2): тот же код, свои данные (решение № 859).
 */
class Goal_Path extends Tool_Page {

	/**
	 * Пределы страницы: целей, этапов, шагов в сумме, записей на одну цель. 10 целей по 1500 записей — 15 000 полей при пределе
	 * страницы 20 000 (Tools::PAGE_MAX).
	 */
	public const GOALS_MAX  = 10;
	public const STAGES_MAX = 30;
	public const STEPS_MAX  = 400;
	public const LOG_MAX    = 1500;
	public const NOTES_MAX  = 400;
	public const TAGS_MAX   = 20;

	/**
	 * Тегов на одной заметке и предел очищенного описания заметки в знаках (JSON заметки не выходит за Tools::VALUE_MAX).
	 */
	public const NOTE_TAGS_MAX = 5;
	public const NOTE_HTML_MAX = 6500;

	/**
	 * Самое длинное описание шага после очистки, знаков.
	 */
	public const STEP_HTML_MAX = 2500;

	/**
	 * Самое длинное описание шага после очистки, знаков (как у заметки).
	 */
	public const STEP_DESC_MAX = 6500;

	/**
	 * Самый длинный прежний текст «Зачем» или «Как» шага, знаков.
	 */
	public const STEP_WHY_MAX = 1000;

	/**
	 * Наибольшее число-цель и наибольшая запись.
	 */
	public const NUM_MAX = 9999999;

	/**
	 * Цветов цели: токены --pj-1 … --pj-6 темы.
	 */
	public const COLORS = 6;

	/**
	 * Самый длинный свой период в днях.
	 */
	public const SPAN_MAX = 1100;

	/**
	 * Ключ страницы.
	 */
	private string $custom_key = '';

	public function __construct( string $key = '' ) {
		$this->custom_key = $key;
	}

	public function key(): string {
		return '' !== $this->custom_key ? $this->custom_key : 'goal-path';
	}

	/**
	 * Название вкладки.
	 */
	public function title(): string {
		return 'Путь к цели';
	}

	/**
	 * Пояснение в настройках.
	 */
	public function note(): string {
		return 'Путь из этапов и шагов, числовые цели с записью результата, статистика и заметки с тегами';
	}

	/**
	 * Значок.
	 */
	public function icon(): string {
		return 'checks';
	}

	/**
	 * Ключ: семейство, идентификатор, второй идентификатор (у записей и шагов). null — ключ не подходит.
	 *
	 * @param string $key Ключ.
	 * @return array{0:string,1:string,2:string}|null
	 */
	private static function split_key( string $key ): ?array {
		if ( 1 === preg_match( '/^cfg\.(title|tab|goal|seed|icon|start|end)\z/D', $key, $m ) ) {
			return array( 'cfg', $m[1], '' );
		}
		if ( 1 === preg_match( '/^(goal|stage|note|tag)\.([a-z0-9]{4,16})\z/D', $key, $m ) ) {
			return array( $m[1], $m[2], '' );
		}
		if ( 1 === preg_match( '/^(step|log)\.([a-z0-9]{4,16})\.([a-z0-9]{4,16})\z/D', $key, $m ) ) {
			return array( $m[1], $m[2], $m[3] );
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
	 * Одна строка без переносов и лишних пробелов.
	 *
	 * @param mixed $value Значение.
	 * @param int   $max   Длина, до которой обрезать (на 1 больше предела, чтобы заметить превышение).
	 */
	private static function line( $value, int $max ): string {
		return mb_substr( trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( is_string( $value ) ? $value : '' ) ) ), 0, $max );
	}

	/**
	 * Настоящая дата ГГГГ-ММ-ДД не раньше 2020 года.
	 *
	 * @param mixed $day Дата.
	 */
	private static function day_ok( $day ): bool {
		return is_string( $day ) && 1 === preg_match( '/^(\d{4})-(\d{2})-(\d{2})\z/D', $day, $m ) && checkdate( (int) $m[2], (int) $m[3], (int) $m[1] ) && $day >= '2020-01-01';
	}

	/**
	 * Целое от $min до $max из числа или строки из цифр; иначе null.
	 *
	 * @param mixed $value Значение.
	 * @param int   $min   Наименьшее.
	 * @param int   $max   Наибольшее.
	 */
	private static function int_in( $value, int $min, int $max ): ?int {
		if ( is_string( $value ) && 1 === preg_match( '/^(0|[1-9][0-9]{0,8})\z/D', $value ) ) {
			$value = (int) $value;
		}
		return is_int( $value ) && $value >= $min && $value <= $max ? $value : null;
	}

	/**
	 * JSON-объект из значения.
	 *
	 * @param string $value JSON.
	 * @return array<string,mixed>|null
	 */
	private static function object( string $value ): ?array {
		$in = json_decode( $value, true, 4 );
		return is_array( $in ) && ! array_is_list( $in ) ? $in : null;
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
			case 'goal':
				return $this->clean_goal( $value );
			case 'stage':
				return $this->clean_stage( $value );
			case 'step':
				return $this->clean_step( $value );
			case 'note':
				return $this->clean_note( $value );
			case 'tag':
				return $this->clean_tag( $value );
		}
		return $this->clean_log( $value );
	}

	/**
	 * Название страницы или общая формулировка.
	 *
	 * @param string $field title или goal.
	 * @param string $value Значение.
	 * @return string|\WP_Error
	 */
	private function clean_cfg( string $field, string $value ) {
		if ( 'seed' === $field ) {
			return '1' === $value ? '1' : Db::bad( 'office_tool_value', 'Отметка стартовых тегов: «1».' );
		}
		if ( 'icon' === $field ) {
			return $this->clean_icon( $value );
		}
		if ( 'start' === $field || 'end' === $field ) {
			return self::day_ok( $value ) ? $value : Db::bad( 'office_tool_value', 'Срок плана: дата ГГГГ-ММ-ДД, не раньше 2020 года.' );
		}
		if ( 'title' === $field ) {
			$text = self::line( $value, 121 );
			return '' !== $text && Text::length( $text ) <= 120 ? $text : Db::bad( 'office_tool_value', 'Название страницы: от 1 до 120 знаков.' );
		}
		if ( 'tab' === $field ) {
			$text = self::line( $value, 31 );
			$text = trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( $value ) ) );
			return '' !== $text ? $text : Db::bad( 'office_tool_value', 'Название вкладки не может быть пустым.' );
		}
		$text = trim( Tools::plain( $value ) );
		return '' !== $text && Text::length( $text ) <= 1000 ? $text : Db::bad( 'office_tool_value', 'Формулировка цели: от 1 до 1000 знаков.' );
	}

	/**
	 * Числовая цель: каноническая JSON-строка.
	 *
	 * @param string $value JSON.
	 * @return string|\WP_Error
	 */
	private function clean_goal( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Цель: неверный формат.' );
		}
		$name = self::line( $in['n'] ?? '', 81 );
		if ( '' === $name || Text::length( $name ) > 80 ) {
			return Db::bad( 'office_tool_value', 'Цель: название от 1 до 80 знаков.' );
		}
		$unit = self::line( $in['u'] ?? '', 21 );
		if ( Text::length( $unit ) > 20 ) {
			return Db::bad( 'office_tool_value', 'Цель: единица не длиннее 20 знаков.' );
		}
		$target = self::int_in( $in['t'] ?? null, 1, self::NUM_MAX );
		$color  = self::int_in( $in['c'] ?? 1, 1, self::COLORS );
		$order  = self::int_in( $in['o'] ?? 0, 0, 99999 );
		$period = $in['p'] ?? '';
		if ( null === $target || null === $color || null === $order || ! in_array( $period, array( 'm', 'w', 'c' ), true ) ) {
			return Db::bad( 'office_tool_value', sprintf( 'Цель «%s»: число от 1 до %d, период — месяц, неделя или свои даты, цвет от 1 до %d.', Text::line( mb_substr( $name, 0, 40 ) ), self::NUM_MAX, self::COLORS ) );
		}
		$start = '';
		$end   = '';
		if ( 'c' === $period ) {
			$start = $in['s'] ?? '';
			$end   = $in['e'] ?? '';
			if ( ! self::day_ok( $start ) || ! self::day_ok( $end ) || $start > $end ) {
				return Db::bad( 'office_tool_value', 'Цель: свой период — две настоящие даты, начало не позже конца.' );
			}
			if ( ( strtotime( $end . ' UTC' ) - strtotime( $start . ' UTC' ) ) / 86400 >= self::SPAN_MAX ) {
				return Db::bad( 'office_tool_value', sprintf( 'Цель: период не длиннее %d дней.', self::SPAN_MAX ) );
			}
		}
		return (string) wp_json_encode(
			array(
				'n' => $name,
				't' => $target,
				'u' => $unit,
				'p' => $period,
				's' => $start,
				'e' => $end,
				'c' => $color,
				'o' => $order,
			),
			JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
		);
	}

	/**
	 * Этап: каноническая JSON-строка.
	 *
	 * @param string $value JSON.
	 * @return string|\WP_Error
	 */
	private function clean_stage( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Этап: неверный формат.' );
		}
		$title = self::line( $in['t'] ?? '', 101 );
		$order = self::int_in( $in['o'] ?? 0, 0, 99999 );
		if ( '' === $title || Text::length( $title ) > 100 || null === $order ) {
			return Db::bad( 'office_tool_value', 'Этап: название от 1 до 100 знаков.' );
		}
		return (string) wp_json_encode(
			array(
				't' => $title,
				'o' => $order,
			),
			JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
		);
	}

	/**
	 * Шаг: каноническая JSON-строка.
	 *
	 * @param string $value JSON.
	 * @return string|\WP_Error
	 */
	private function clean_step( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Шаг: неверный формат.' );
		}
		$title = self::line( $in['t'] ?? '', 201 );
		$order = self::int_in( $in['o'] ?? 0, 0, 99999 );
		$done  = self::int_in( $in['d'] ?? 0, 0, 1 );
		if ( '' === $title || Text::length( $title ) > 200 || null === $order || null === $done ) {
			return Db::bad( 'office_tool_value', 'Шаг: название от 1 до 200 знаков, отметка 0 или 1.' );
		}
		$out = array(
			't' => $title,
			'o' => $order,
			'd' => $done,
		);
		if ( isset( $in['h'] ) ) {
			$html = is_string( $in['h'] ) ? Sanitizer::clean( $in['h'], false, true ) : null;
			if ( null === $html ) {
				return Db::bad( 'office_tool_value', 'Шаг: текст — строка.' );
			}
			if ( Text::length( $html ) > self::STEP_HTML_MAX ) {
				return Db::bad( 'office_tool_value', sprintf( 'Шаг: текст после очистки не длиннее %d знаков.', self::STEP_HTML_MAX ) );
			}
			if ( ! Sanitizer::is_blank( $html ) ) {
				$out['h'] = $html;
			}
		}
		$legacy = array();
		foreach ( array( 'w' => 'Зачем', 'k' => 'Как' ) as $field => $label ) {
			if ( ! isset( $in[ $field ] ) ) {
				continue;
			}
			$text = is_string( $in[ $field ] ) ? trim( Tools::plain( $in[ $field ] ) ) : null;
			if ( null === $text || Text::length( $text ) > self::STEP_WHY_MAX ) {
				return Db::bad( 'office_tool_value', sprintf( 'Шаг: «%s» — текст не длиннее %d знаков.', $label, self::STEP_WHY_MAX ) );
			}
			if ( '' !== $text ) {
				$legacy[ $label ] = $text;
			}
		}
		if ( isset( $in['x'] ) || $legacy ) {
			$html = isset( $in['x'] ) && is_string( $in['x'] ) ? Sanitizer::clean( $in['x'], false, true ) : ( isset( $in['x'] ) ? null : '' );
			if ( null === $html ) {
				return Db::bad( 'office_tool_value', 'Шаг: описание — строка.' );
			}
			$html = Sanitizer::is_blank( $html ) ? '' : $html;
			foreach ( $legacy as $label => $text ) {
				$html .= '<p><strong>' . $label . ':</strong> ' . htmlspecialchars( $text, ENT_NOQUOTES, 'UTF-8' ) . '</p>';
			}
			if ( Text::length( $html ) > self::STEP_DESC_MAX ) {
				return Db::bad( 'office_tool_value', sprintf( 'Шаг: описание после очистки не длиннее %d знаков.', self::STEP_DESC_MAX ) );
			}
			if ( '' !== $html ) {
				$out['x'] = $html;
			}
		}
		$json = (string) wp_json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Шаг слишком длинный: сократи описание.' );
	}

	/**
	 * Шаг из строки значения как массив (null — не шаг).
	 *
	 * @param string $key   Ключ.
	 * @param string $value Значение.
	 * @return array<string,mixed>|null
	 */
	private static function step_of( string $key, string $value ): ?array {
		$split = self::split_key( $key );
		return null !== $split && 'step' === $split[0] ? self::object( $value ) : null;
	}

	/**
	 * Описание шага как оно будет после записи: x плюс склеенные прежние «Зачем» и «Как».
	 *
	 * @param array<string,mixed> $step Шаг.
	 */
	private function desc_of( array $step ): string {
		$clean = $this->clean_step( (string) wp_json_encode( array( 't' => 'а' ) + array_intersect_key( $step, array_flip( array( 'x', 'w', 'k' ) ) ), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
		$data  = is_string( $clean ) ? self::object( $clean ) : null;
		return (string) ( $data['x'] ?? '' );
	}

	/**
	 * Импорт дописывает в существующий шаг описание, если на странице оно пусто, а в тексте есть. Остальное в шаге не трогает.
	 *
	 * @param string $key      Ключ.
	 * @param string $current  Значение на странице.
	 * @param string $incoming Значение из текста.
	 */
	public function import_fill( string $key, string $current, string $incoming ): ?string {
		$old = self::step_of( $key, $current );
		$new = self::step_of( $key, $incoming );
		if ( null === $old || null === $new || '' !== $this->desc_of( $old ) ) {
			return null;
		}
		$desc = $this->desc_of( $new );
		if ( '' === $desc ) {
			return null;
		}
		unset( $old['w'], $old['k'] );
		$old['x'] = $desc;
		$clean    = $this->clean_step( (string) wp_json_encode( $old, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
		return is_wp_error( $clean ) ? null : $clean;
	}

	/**
	 * «Заменить» не стирает описание, которого нет в тексте.
	 *
	 * @param string $key      Ключ.
	 * @param string $current  Значение на странице.
	 * @param string $incoming Значение из текста.
	 */
	public function import_replace( string $key, string $current, string $incoming ): string {
		$old = self::step_of( $key, $current );
		$new = self::step_of( $key, $incoming );
		if ( null === $old || null === $new ) {
			return $incoming;
		}
		if ( '' === $this->desc_of( $new ) && '' !== $this->desc_of( $old ) ) {
			unset( $new['w'], $new['k'] );
			$new['x'] = $this->desc_of( $old );
		}
		$clean = $this->clean_step( (string) wp_json_encode( $new, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
		return is_wp_error( $clean ) ? $incoming : $clean;
	}

	/**
	 * Момент ГГГГ-ММ-ДДTЧЧ:ММ:ССZ (UTC) с 2020 года не позже послезавтра (часовые пояса и часы устройства).
	 *
	 * @param mixed $stamp Момент.
	 */
	private static function stamp_ok( $stamp ): bool {
		if ( ! is_string( $stamp ) || 1 !== preg_match( '/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\dZ\z/D', $stamp, $m ) ) {
			return false;
		}
		return self::day_ok( $m[1] ) && $stamp <= gmdate( 'Y-m-d\TH:i:s\Z', time() + 172800 );
	}

	/**
	 * Заметка: каноническая JSON-строка. Описание очищается тем же путём, что «Общий список» (теги облегчённого редактора).
	 *
	 * @param string $value JSON.
	 * @return string|\WP_Error
	 */
	private function clean_note( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Заметка: неверный формат.' );
		}
		$title = self::line( $in['t'] ?? '', 121 );
		if ( '' === $title || Text::length( $title ) > 120 ) {
			return Db::bad( 'office_tool_value', 'Заметка: название от 1 до 120 знаков.' );
		}
		$html = is_string( $in['h'] ?? '' ) ? Sanitizer::clean( (string) ( $in['h'] ?? '' ), false, true ) : null;
		if ( null === $html ) {
			return Db::bad( 'office_tool_value', 'Заметка: описание — строка.' );
		}
		if ( Sanitizer::is_blank( $html ) ) {
			$html = '';
		}
		if ( Text::length( $html ) > self::NOTE_HTML_MAX ) {
			return Db::bad( 'office_tool_value', sprintf( 'Заметка: описание после очистки не длиннее %d знаков.', self::NOTE_HTML_MAX ) );
		}
		$fav     = self::int_in( $in['f'] ?? 0, 0, 1 );
		$urgency = self::int_in( $in['u'] ?? 0, 0, 2 );
		$order   = self::int_in( $in['o'] ?? 0, -99999, 99999 );
		$tags    = $in['g'] ?? array();
		if ( null === $order ) {
			return Db::bad( 'office_tool_value', 'Заметка: порядок — целое число от −99999 до 99999.' );
		}
		if ( null === $fav || null === $urgency || ! is_array( $tags ) || ! array_is_list( $tags ) ) {
			return Db::bad( 'office_tool_value', 'Заметка: избранное 0 или 1, срочность от 0 до 2, теги — список.' );
		}
		$ids = array();
		foreach ( $tags as $id ) {
			if ( ! is_string( $id ) || 1 !== preg_match( '/^[a-z0-9]{4,16}\z/D', $id ) ) {
				return Db::bad( 'office_tool_value', 'Заметка: у тега неверный идентификатор.' );
			}
			$ids[ $id ] = true;
		}
		$ids = array_keys( $ids );
		if ( count( $ids ) > self::NOTE_TAGS_MAX ) {
			return Db::bad( 'office_tool_value', sprintf( 'Тегов на одной заметке не больше %d.', self::NOTE_TAGS_MAX ) );
		}
		$created  = $in['c'] ?? null;
		$modified = $in['m'] ?? null;
		if ( ! self::stamp_ok( $created ) || ! self::stamp_ok( $modified ) || $modified < $created ) {
			return Db::bad( 'office_tool_value', 'Заметка: даты создания и изменения — настоящие, изменена не раньше, чем создана.' );
		}
		$out = (string) wp_json_encode(
			array(
				't' => $title,
				'h' => $html,
				'f' => $fav,
				'u' => $urgency,
				'g' => $ids,
				'c' => $created,
				'm' => $modified,
				'o' => $order,
			),
			JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
		);
		return Text::length( $out ) <= Tools::VALUE_MAX ? $out : Db::bad( 'office_tool_value', 'Заметка слишком длинная: сократи описание.' );
	}

	/**
	 * Тег заметок: каноническая JSON-строка.
	 *
	 * @param string $value JSON.
	 * @return string|\WP_Error
	 */
	private function clean_tag( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Тег: неверный формат.' );
		}
		$name  = self::line( $in['n'] ?? '', 31 );
		$color = self::int_in( $in['c'] ?? 1, 1, self::COLORS );
		$order = self::int_in( $in['o'] ?? 0, 0, 99999 );
		if ( '' === $name || Text::length( $name ) > 30 || null === $color || null === $order ) {
			return Db::bad( 'office_tool_value', sprintf( 'Тег: название от 1 до 30 знаков, цвет от 1 до %d.', self::COLORS ) );
		}
		return (string) wp_json_encode(
			array(
				'n' => $name,
				'c' => $color,
				'o' => $order,
			),
			JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
		);
	}

	/**
	 * Запись результата «ГГГГ-ММ-ДД N»: дата с 2020 года не позже завтрашнего дня (часовые пояса), число от 1.
	 *
	 * @param string $value Значение.
	 * @return string|\WP_Error
	 */
	private function clean_log( string $value ) {
		if ( 1 !== preg_match( '/^(\d{4}-\d{2}-\d{2}) ([1-9][0-9]{0,6})\z/D', $value, $m ) || ! self::day_ok( $m[1] ) || $m[1] > gmdate( 'Y-m-d', time() + 172800 ) ) {
			return Db::bad( 'office_tool_value', sprintf( 'Запись: «ГГГГ-ММ-ДД число», число от 1 до %d, дата с 2020 года не позже завтрашнего дня.', self::NUM_MAX ) );
		}
		return $m[1] . ' ' . $m[2];
	}

	/**
	 * Пределы и целостность после записи: целей, этапов, шагов, записей на цель; запись без цели и шаг без этапа не остаются.
	 *
	 * @param array<string,?string> $writes Что пишется (null — удалить).
	 * @param list<string>          $stored Ключи, которые уже есть на странице.
	 */
	public function check_write( array $writes, array $stored ): ?\WP_Error {
		$final = array_fill_keys( array_map( 'strval', $stored ), true );
		foreach ( $writes as $key => $value ) {
			if ( null === $value ) {
				unset( $final[ (string) $key ] );
			} else {
				$final[ (string) $key ] = true;
			}
		}
		$counts = array(
			'goal'  => 0,
			'stage' => 0,
			'step'  => 0,
			'note'  => 0,
			'tag'   => 0,
		);
		$logs   = array();
		foreach ( array_keys( $final ) as $key ) {
			$split = self::split_key( (string) $key );
			if ( null === $split ) {
				continue;
			}
			if ( isset( $counts[ $split[0] ] ) ) {
				++$counts[ $split[0] ];
			}
			if ( 'log' === $split[0] ) {
				$logs[ $split[1] ] = ( $logs[ $split[1] ] ?? 0 ) + 1;
				if ( ! isset( $final[ 'goal.' . $split[1] ] ) ) {
					return Db::bad( 'office_tool_orphan', 'Запись результата без цели: сначала удали записи, потом цель.' );
				}
			} elseif ( 'step' === $split[0] && ! isset( $final[ 'stage.' . $split[1] ] ) ) {
				return Db::bad( 'office_tool_orphan', 'Шаг без этапа: сначала удали шаги, потом этап.' );
			}
		}
		$limits = array(
			'goal'  => array( self::GOALS_MAX, 'Целей не больше %d.' ),
			'stage' => array( self::STAGES_MAX, 'Этапов не больше %d.' ),
			'step'  => array( self::STEPS_MAX, 'Шагов не больше %d.' ),
			'note'  => array( self::NOTES_MAX, 'Заметок не больше %d.' ),
			'tag'   => array( self::TAGS_MAX, 'Тегов не больше %d.' ),
		);
		foreach ( $limits as $family => $limit ) {
			if ( $counts[ $family ] > $limit[0] ) {
				return Db::bad( 'office_tool_full', sprintf( $limit[1], $limit[0] ) );
			}
		}
		// Записываемая заметка ссылается только на теги, которые есть на странице (в том числе пишутся вместе с ней). Заметки, которых
		// в пакете нет, сервер не перечитывает: тег, снятый с них не в этом пакете, экран просто не показывает.
		foreach ( $writes as $key => $value ) {
			$split = self::split_key( (string) $key );
			if ( null === $value || null === $split || 'note' !== $split[0] ) {
				continue;
			}
			$note = self::object( $value );
			foreach ( is_array( $note['g'] ?? null ) ? $note['g'] : array() as $id ) {
				if ( ! is_string( $id ) || ! isset( $final[ 'tag.' . $id ] ) ) {
					return Db::bad( 'office_tool_orphan', 'Заметка ссылается на тег, которого нет: сначала создай тег.' );
				}
			}
		}
		foreach ( $logs as $n ) {
			if ( $n > self::LOG_MAX ) {
				return Db::bad( 'office_tool_full', sprintf( 'Записей у одной цели не больше %d.', self::LOG_MAX ) );
			}
		}
		return null;
	}

	/**
	 * Шаги связаны с делами календаря (Step_Links): название, отметка и удаление шага передаются делу.
	 *
	 * @param array{id:int,project_id:int} $inst    Страница проекта.
	 * @param array<string,?string>        $changes Что записано.
	 */
	public function after_write( array $inst, array $changes ): void {
		Step_Links::sync_steps( $inst + array( 'key' => $this->key() ), $changes );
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
					'start' => 'Начало срока плана',
					'end'   => 'Конец срока плана',
					'goal'  => 'Общая формулировка',
					'seed'  => 'Стартовые теги заметок созданы',
				);
				return array( $labels[ $split[1] ], $value );
			case 'goal':
				return array(
					'Цель',
					trim( ( $data['n'] ?? '' ) . ': ' . ( $data['t'] ?? '' ) . ' ' . ( $data['u'] ?? '' ) ),
				);
			case 'stage':
				return array( 'Этап', (string) ( $data['t'] ?? '' ) );
			case 'step':
				return array(
					'Шаг',
					( $data['t'] ?? '' ) . ( ! empty( $data['d'] ) ? ' (выполнен)' : '' ) . ( ! empty( $data['x'] ) || ! empty( $data['w'] ) || ! empty( $data['k'] ) ? ' · есть описание' : '' ),
				);
			case 'note':
				$level = array( 'не срочно', 'важно', 'срочно' )[ (int) ( $data['u'] ?? 0 ) ] ?? 'не срочно';
				return array( 'Заметка', trim( ( $data['t'] ?? '' ) . ' (' . $level . ( ! empty( $data['f'] ) ? ', избранная' : '' ) . ')' ) );
			case 'tag':
				return array( 'Тег заметок', (string) ( $data['n'] ?? '' ) );
		}
		return array( 'Запись цели ' . $split[1], str_replace( ' ', ': +', $value ) );
	}
}
