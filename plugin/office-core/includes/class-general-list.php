<?php
/**
 * «Заметки» (прежний «Общий список»): один свободный текстовый блок владелицы (заметки и пункты с галочками).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- своя таблица, имя из Schema::table().

/**
 * Одна запись на пользователя с office_manage, не на день и не на проект. Формат как у постов: очищенный HTML (профиль «list»),
 * рядом Markdown и чистый текст. Правка идёт с версией, с которой клиент открыл список: если на сервере новее, 409 с текущей.
 * В экспорт и импорт проектов и в поиск не входит. Название блока и состояние «свёрнут» хранятся в той же строке и версию текста не трогают.
 */
final class General_List {

	/**
	 * Предел очищенного HTML в знаках; Markdown и текст режутся до него же.
	 */
	public const MAX = 100000;

	/**
	 * Метка «ещё не сохранялся»: строка создаётся при первой правке и до неё несёт эту дату.
	 */
	private const NEVER = '2000-01-01 00:00:00';

	/**
	 * Название блока по умолчанию и предел его длины в знаках.
	 */
	public const TITLE         = 'Заметки';
	public const TITLE_MAX_LEN = 60;

	/**
	 * Список пользователя; пустой, если его ещё не правили.
	 *
	 * @param int $user_id Пользователь.
	 * @return array{html:string,md:string,text:string,updated_at:?string,title:string,collapsed:bool}
	 */
	public static function get( int $user_id ): array {
		return self::shape( self::row( $user_id ) );
	}

	/**
	 * Сохраняет список.
	 *
	 * @param int         $user_id  Пользователь.
	 * @param string      $html     HTML от редактора.
	 * @param string      $md       Markdown от редактора.
	 * @param string|null $expected updated_at клиента (ISO) или null, если список у него был пустым.
	 * @return array{html:string,md:string,text:string,updated_at:?string,title:string,collapsed:bool}|\WP_Error
	 */
	public static function save( int $user_id, string $html, string $md, ?string $expected ) {
		$html = Sanitizer::clean( $html, false, true );
		if ( Sanitizer::is_blank( $html ) ) {
			$html = '';
		}
		if ( mb_strlen( $html, 'UTF-8' ) > self::MAX ) {
			return Db::bad( 'office_list_too_long', 'Заметки слишком длинные: не больше 100 000 знаков. Сократи текст.' );
		}
		$text = Sanitizer::to_text( $html );
		$md   = '' === $html ? '' : self::clean_md( $md );
		$base = null === $expected ? self::NEVER : ( Db::from_iso( $expected ) ?? self::NEVER );

		global $wpdb;
		$table = Schema::table( 'general_list' );

		return Db::transaction(
			static function () use ( $wpdb, $table, $user_id, $html, $md, $text, $base ) {
				$now = Schema::now();
				Db::ok(
					$wpdb->query(
						$wpdb->prepare(
							"INSERT IGNORE INTO $table (user_id, content_html, content_md, content_text, created_at, updated_at) VALUES (%d, '', '', '', %s, %s)",
							$user_id,
							$now,
							self::NEVER
						)
					)
				);
				$row = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM $table WHERE user_id = %d FOR UPDATE", $user_id ), ARRAY_A );
				if ( ! $row ) {
					return Rest\Base::db_error();
				}
				if ( strcmp( (string) $row['updated_at'], $base ) > 0 ) {
					return Db::conflict( 'office_conflict', 'Заметки уже изменили в другом окне.', array( 'current' => self::shape( $row ) ) );
				}
				if ( $html === $row['content_html'] ) {
					return self::shape( $row );
				}
				Db::ok(
					$wpdb->update(
						$table,
						array(
							'content_html' => $html,
							'content_md'   => $md,
							'content_text' => $text,
							'updated_at'   => $now,
						),
						array( 'user_id' => $user_id )
					)
				);
				return self::shape( self::row( $user_id ) );
			}
		);
	}

	/**
	 * Название и состояние «свёрнут» без проверки версии текста: последняя запись побеждает.
	 *
	 * @param int         $user_id   Пользователь.
	 * @param string|null $title     Новое название или null, если не менять; пустое возвращает название по умолчанию.
	 * @param bool|null   $collapsed Свёрнут ли блок или null, если не менять.
	 * @return array{html:string,md:string,text:string,updated_at:?string,title:string,collapsed:bool}|\WP_Error
	 */
	public static function set_view( int $user_id, ?string $title, ?bool $collapsed ) {
		$fields = array();
		if ( null !== $title ) {
			$title = sanitize_text_field( $title );
			$title = trim( mb_substr( $title, 0, self::TITLE_MAX_LEN, 'UTF-8' ) );
			if ( self::TITLE === $title ) {
				$title = '';
			}
			$fields['title'] = $title;
		}
		if ( null !== $collapsed ) {
			$fields['collapsed'] = $collapsed ? 1 : 0;
		}
		if ( $fields ) {
			global $wpdb;
			$table = Schema::table( 'general_list' );
			Db::ok(
				$wpdb->query(
					$wpdb->prepare(
						"INSERT IGNORE INTO $table (user_id, content_html, content_md, content_text, created_at, updated_at) VALUES (%d, '', '', '', %s, %s)",
						$user_id,
						Schema::now(),
						self::NEVER
					)
				)
			);
			Db::ok( $wpdb->update( $table, $fields, array( 'user_id' => $user_id ) ) );
		}
		return self::get( $user_id );
	}

	/**
	 * Строка из базы.
	 *
	 * @param int $user_id Пользователь.
	 * @return array<string,mixed>|null
	 */
	private static function row( int $user_id ): ?array {
		global $wpdb;
		$table = Schema::table( 'general_list' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM $table WHERE user_id = %d", $user_id ), ARRAY_A );
		return $row ? $row : null;
	}

	/**
	 * Ответ API.
	 *
	 * @param array<string,mixed>|null $row Строка или null.
	 * @return array{html:string,md:string,text:string,updated_at:?string,title:string,collapsed:bool}
	 */
	private static function shape( ?array $row ): array {
		$saved = $row && self::NEVER !== $row['updated_at'];
		return array(
			'html'       => $saved ? (string) $row['content_html'] : '',
			'md'         => $saved ? (string) $row['content_md'] : '',
			'text'       => $saved ? (string) $row['content_text'] : '',
			'updated_at' => $saved ? Db::iso( (string) $row['updated_at'] ) : null,
			'title'      => $row && '' !== (string) $row['title'] ? (string) $row['title'] : self::TITLE,
			'collapsed'  => $row && ! empty( $row['collapsed'] ),
		);
	}

	/**
	 * Markdown от редактора: без управляющих символов, не длиннее предела.
	 *
	 * @param string $md Текст.
	 */
	private static function clean_md( string $md ): string {
		return Sanitizer::clean_md( $md, self::MAX );
	}
}
