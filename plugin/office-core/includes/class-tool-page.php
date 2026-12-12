<?php
/**
 * Страница-инструмент проекта: описание одной конкретной страницы.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Каждая страница — свой класс-наследник в includes/tools/, внесённый в Tools::REGISTRY. Общего стандарта полей нет:
 * страница сама решает, какие ключи хранит, как их проверять и как выглядят её выгрузка и импорт Markdown.
 * Шаблон страницы — theme/office-app/templates/tools/{key}.php, скрипт — src/js/tools/{key}.js (собирается в assets/dist).
 * Значения хранятся строками: на экране выводятся только как текст (textContent), HTML в значениях не бывает.
 */
abstract class Tool_Page {

	/**
	 * Предел значения в знаках по умолчанию; страница может задать свой, но не больше Tools::VALUE_MAX.
	 */
	public const VALUE_MAX = 2000;

	/**
	 * Предел текста импорта в знаках; страница может задать больший (у «Стены» он равен пределу значений страницы).
	 */
	public function import_max(): int {
		return Tools::IMPORT_MAX;
	}

	/**
	 * Предел суммарной длины значений страницы в знаках.
	 */
	public function page_chars(): int {
		return Tools::PAGE_CHARS;
	}

	/**
	 * Ключ страницы: латиница в нижнем регистре, цифры и дефис, 2–40 знаков. Он же часть адреса /project/{id}/tool/{key}/.
	 */
	abstract public function key(): string;

	/**
	 * Название вкладки.
	 */
	abstract public function title(): string;

	/**
	 * Ключ страницы, в чьих значениях лежат данные этой страницы. По умолчанию свой; страница-сводка читает и пишет значения другой
	 * страницы проекта (одни и те же данные на двух экранах).
	 */
	public function storage_key(): string {
		return $this->key();
	}

	/**
	 * Видит ли страница поле общего хранилища. По умолчанию все; сводка видит только свои семейства ключей.
	 *
	 * @param string $key Ключ поля.
	 */
	public function exposes( string $key ): bool {
		return true;
	}

	/**
	 * Пояснение у переключателя в «Настройках проекта».
	 */
	public function note(): string {
		return '';
	}

	/**
	 * Значок вкладки из спрайта темы (имя без i-).
	 */
	public function icon(): string {
		return 'table';
	}

	/**
	 * Значок страницы в проекте (поле cfg.icon): только имя из Tools::ICONS. Страница вызывает это из clean_value для своего cfg.icon.
	 * Выбор значка рисует src/js/tools/tool-icon.js; пустое значение страница хранит как отсутствие поля (значок по умолчанию).
	 *
	 * @param string $value Значение.
	 * @return string|\WP_Error
	 */
	protected function clean_icon( string $value ) {
		return isset( Tools::ICONS[ $value ] ) ? $value : Db::bad( 'office_tool_value', 'Значок страницы: выбери значок из списка.' );
	}

	/**
	 * Подходит ли ключ поля. По умолчанию: латиница в нижнем регистре, цифры, точка, дефис, подчёркивание; до 100 знаков.
	 *
	 * @param string $key Ключ.
	 */
	public function valid_key( string $key ): bool {
		return 1 === preg_match( '/^[a-z0-9][a-z0-9._-]{0,99}$/D', $key );
	}

	/**
	 * Очищает значение поля. По умолчанию: без невидимых и управляющих символов (переносы строк остаются), не длиннее VALUE_MAX.
	 *
	 * @param string $key   Ключ поля.
	 * @param string $value Значение от клиента или из импорта.
	 * @return string|\WP_Error
	 */
	public function clean_value( string $key, string $value ) {
		$value = Tools::plain( $value );
		if ( Text::length( $value ) > min( static::VALUE_MAX, Tools::VALUE_MAX ) ) {
			return Db::bad( 'office_tool_value_long', sprintf( 'Поле «%s»: не длиннее %d знаков.', $key, min( static::VALUE_MAX, Tools::VALUE_MAX ) ) );
		}
		return $value;
	}

	/**
	 * Очищает значение-ссылку: пусто или https://, http://, mailto: (Tools::safe_url). Страница с ссылками вызывает это из clean_value
	 * для своих полей; на экране ссылку собирает только помощник из tool-link.js, не innerHTML.
	 *
	 * @param string $key   Ключ поля.
	 * @param string $value Значение.
	 * @return string|\WP_Error
	 */
	protected function clean_url( string $key, string $value ) {
		if ( '' === $value ) {
			return '';
		}
		return null !== Tools::safe_url( $value ) ? $value : Db::bad( 'office_tool_url', sprintf( 'Поле «%s»: допустимы только ссылки https://, http:// и mailto:.', $key ) );
	}

	/**
	 * Поле, которое импорт не меняет никогда (ни с «Заменить»), если оно уже заполнено: то, что владелица правит на экране.
	 * Пустое поле импорт заполняет. По умолчанию таких нет (№ 740).
	 *
	 * @param string $key Ключ поля.
	 */
	public function import_keeps( string $key ): bool {
		return false;
	}

	/**
	 * Что импорт дописывает в уже заполненное поле без «Заменить»: значение страницы с заполненными пустыми частями
	 * или null, если дописывать нечего. По умолчанию ничего.
	 *
	 * @param string $key      Ключ поля.
	 * @param string $current  Значение на странице.
	 * @param string $incoming Значение из текста.
	 */
	public function import_fill( string $key, string $current, string $incoming ): ?string {
		return null;
	}

	/**
	 * Что запишет «Заменить» вместо значения на странице. По умолчанию значение из текста целиком.
	 *
	 * @param string $key      Ключ поля.
	 * @param string $current  Значение на странице.
	 * @param string $incoming Значение из текста.
	 */
	public function import_replace( string $key, string $current, string $incoming ): string {
		return $incoming;
	}

	/**
	 * Значения, которые считаются текущими при сравнении с импортом: то, что лежит на странице, а для ключей из текста без значения —
	 * встроенное значение страницы (если оно есть). По умолчанию только то, что лежит на странице.
	 *
	 * @param array<string,string> $current Значения, что лежат на странице.
	 * @param list<string>         $keys    Ключи из текста.
	 * @return array<string,string>
	 */
	public function with_defaults( array $current, array $keys ): array {
		return $current;
	}

	/**
	 * Проверка пакета записи против того, что уже лежит на странице (ключи-сироты, предел числа записей). Вызывается из записи
	 * и из импорта; null — можно писать.
	 *
	 * @param array<string,?string> $writes Что пишется (null — удалить).
	 * @param list<string>          $stored Ключи, которые уже есть на странице.
	 */
	public function check_write( array $writes, array $stored ): ?\WP_Error {
		return null;
	}

	/**
	 * Проверка пакета записи с доступом к строке страницы (нужна странице, чьи правила зависят от уже записанных значений).
	 * Вызывается внутри транзакции записи и импорта. По умолчанию — check_write.
	 *
	 * @param array{id:int,project_id:int} $inst   Страница проекта.
	 * @param array<string,?string>        $writes Что пишется (null — удалить).
	 * @param list<string>                 $stored Ключи, которые уже есть на странице.
	 */
	public function check_write_for( array $inst, array $writes, array $stored ): ?\WP_Error {
		return $this->check_write( $writes, $stored );
	}

	/**
	 * Значения записаны (запись или импорт), транзакция закрыта. Страница, чьи данные связаны с другими таблицами, обновляет их здесь.
	 *
	 * @param array{id:int,project_id:int} $inst    Страница проекта.
	 * @param array<string,?string>        $changes Что записано: ключ => значение или null (удалено).
	 */
	public function after_write( array $inst, array $changes ): void {}

	/**
	 * Можно ли включить страницу в проекте (предел по сайту и т. п.). Вызывается при включении; null — можно.
	 *
	 * @param int $project_id Проект.
	 */
	public function may_enable( int $project_id ): ?\WP_Error {
		return null;
	}

	/**
	 * Как показать поле в предпросмотре импорта: пара «подпись, значение». По умолчанию — ключ и значение как есть.
	 *
	 * @param string $key   Ключ поля.
	 * @param string $value Значение.
	 * @return array{0:string,1:string}
	 */
	public function describe( string $key, string $value ): array {
		return array( $key, $value );
	}

	/**
	 * Как показать отличие при импорте: [подпись, сейчас, в тексте].
	 *
	 * @param string               $key     Ключ поля.
	 * @param string               $old     Текущее значение.
	 * @param string               $new     Новое значение.
	 * @param array<string,string> $context Контекст значений страницы (названия полей и т. п.).
	 * @return array{0:string,1:string,2:string}
	 */
	public function describe_diff( string $key, string $old, string $new, array $context = array() ): array {
		return array(
			$this->describe( $key, $new )[0],
			$this->describe( $key, $old )[1],
			$this->describe( $key, $new )[1],
		);
	}

	/**
	 * Копия значений, которые «Заменить» затирает при импорте ($old — только они). По умолчанию — обычная выгрузка.
	 *
	 * @param array<string,string> $old     Старые значения заменяемых полей.
	 * @param array<string,mixed>  $project Проект (id, title).
	 */
	public function backup( array $old, array $project ): string {
		return $this->export( $old, $project );
	}

	/**
	 * Выгрузка в Markdown. По умолчанию: заголовок и список «- ключ: значение» (переносы строк — как \n).
	 *
	 * @param array<string,string> $values  Значения страницы, ключ => значение, по ключу.
	 * @param array<string,mixed>  $project Проект (id, title).
	 */
	public function export( array $values, array $project ): string {
		$lines = array( '# ' . $this->title() . ': ' . $project['title'], '' );
		foreach ( $values as $key => $value ) {
			$lines[] = '- ' . $key . ': ' . str_replace( array( '\\', "\n" ), array( '\\\\', '\\n' ), $value );
		}
		return implode( "\n", $lines ) . "\n";
	}

	/**
	 * Разбор Markdown для импорта в пары «ключ — значение». По умолчанию: строки «- ключ: значение», остальное пропускается.
	 * Проверку ключей и значений делает Tools после разбора. Ошибки (errors) запрещают запись импорта,
	 * предупреждения (warnings) только показываются в предпросмотре.
	 *
	 * @param string $markdown Текст.
	 * @return array{values:array<string,string>,errors:list<string>,warnings:list<string>}
	 */
	public function parse( string $markdown ): array {
		$values   = array();
		$warnings = array();
		foreach ( preg_split( '/\R/u', $markdown ) as $n => $line ) {
			if ( ! preg_match( '/^\s*[-*]\s+([^:\s]+):[ \t]?(.*)$/u', $line, $m ) ) {
				continue;
			}
			if ( isset( $values[ $m[1] ] ) ) {
				$warnings[] = sprintf( 'Строка %d: ключ «%s» повторяется, взято первое значение.', $n + 1, $m[1] );
				continue;
			}
			$values[ $m[1] ] = (string) preg_replace_callback( '/\\\\(\\\\|n)/', static fn( $x ) => 'n' === $x[1] ? "\n" : '\\', rtrim( $m[2] ) );
		}
		return array(
			'values'   => $values,
			'errors'   => array(),
			'warnings' => $warnings,
		);
	}
}
