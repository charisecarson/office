<?php
/**
 * Основа контроллеров REST.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Text;

defined( 'ABSPATH' ) || exit;

/**
 * Пространство office/v1, общие проверки прав и ошибки.
 * У каждого маршрута свой permission_callback; маршрутов без проверки нет.
 */
abstract class Base {

	public const NS = 'office/v1';

	/**
	 * Регистрирует маршруты контроллера.
	 */
	abstract public function register(): void;

	/**
	 * Запись: только office_manage.
	 *
	 * @return true|\WP_Error
	 */
	public function can_manage() {
		return office_can_manage() ? true : self::forbidden();
	}

	/**
	 * Чтение списков: office_manage или office_read; дальше данные фильтруются по проектам.
	 *
	 * @return true|\WP_Error
	 */
	public function can_read() {
		return office_can_manage() || current_user_can( 'office_read' ) ? true : self::forbidden();
	}

	/**
	 * Схема аргумента «положительный id».
	 *
	 * @return array<string,mixed>
	 */
	protected static function id_arg(): array {
		return array(
			'type'     => 'integer',
			'minimum'  => 1,
			'required' => true,
		);
	}

	/**
	 * Схема аргумента «строка одной строкой».
	 *
	 * @param int  $max      Длина в символах.
	 * @param bool $required Обязателен ли.
	 * @return array<string,mixed>
	 */
	protected static function line_arg( int $max, bool $required = true ): array {
		return array(
			'type'              => 'string',
			'required'          => $required,
			'minLength'         => 1,
			'maxLength'         => $max * 2,
			'sanitize_callback' => static fn( $value ) => Text::line( $value ),
			'validate_callback' => 'rest_validate_request_arg',
		);
	}

	/**
	 * Проверяет строку после нормализации.
	 *
	 * @param string $value Нормализованная строка.
	 * @param int    $max   Длина в символах.
	 * @param string $label Что проверяем, для сообщения.
	 * @return true|\WP_Error
	 */
	protected static function check_line( string $value, int $max, string $label ) {
		if ( '' === $value ) {
			return new \WP_Error( 'office_empty', $label . ': пустое значение.', array( 'status' => 400 ) );
		}
		if ( Text::length( $value ) > $max ) {
			return new \WP_Error( 'office_too_long', sprintf( '%s: не длиннее %d символов.', $label, $max ), array( 'status' => 400 ) );
		}
		return true;
	}

	/**
	 * Узел, который текущий пользователь может читать (проект и задача); иначе 404.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	protected static function readable_node( int $id ) {
		$node = \Office\Core\Nodes::row( $id );
		// Архивное и скрытое от клиентов клиент не видит: для него этого не существует.
		if ( ! $node || ! office_can_read_node( get_current_user_id(), $node ) ) {
			return self::not_found( 'Не найдено. Обнови страницу.' );
		}
		return $node;
	}

	/**
	 * Проект, в который владелица может писать (сбор материалов, оплаты): не проект или чужой id — 404, архивный — 409.
	 *
	 * @param int  $id    Проект.
	 * @param bool $write Нужна ли запись: для чтения архивный проект подходит.
	 * @return array<string,mixed>|\WP_Error
	 */
	protected static function project_node( int $id, bool $write = true ) {
		$node = \Office\Core\Nodes::row( $id );
		if ( ! $node || 0 !== $node['depth'] ) {
			return self::not_found( 'Проект не найден. Обнови страницу.' );
		}
		if ( $write && \Office\Core\Nodes::is_hidden( $node ) ) {
			return new \WP_Error( 'office_archived', 'Проект в архиве. Сначала верни.', array( 'status' => 409 ) );
		}
		return $node;
	}

	/**
	 * Заметка или карточка, которую текущий пользователь может читать; иначе 404.
	 *
	 * @param int $id Заметка.
	 * @return array<string,mixed>|\WP_Error
	 */
	protected static function readable_note( int $id ) {
		$note    = \Office\Core\Notes::row( $id );
		$allowed = $note && office_can_read_note( get_current_user_id(), $note );
		if ( ! $allowed ) {
			return self::not_found( 'Пост не найден. Обнови страницу.' );
		}
		return $note;
	}

	/**
	 * Нет прав.
	 */
	public static function forbidden(): \WP_Error {
		return new \WP_Error( 'rest_forbidden', 'Недостаточно прав.', array( 'status' => rest_authorization_required_code() ) );
	}

	/**
	 * Не найдено.
	 *
	 * @param string $message Сообщение.
	 */
	public static function not_found( string $message ): \WP_Error {
		return new \WP_Error( 'office_not_found', $message, array( 'status' => 404 ) );
	}

	/**
	 * Ошибка базы. Подробности не уходят клиенту.
	 */
	public static function db_error(): \WP_Error {
		return new \WP_Error( 'office_db_error', 'Не удалось сохранить. Попробуй ещё раз.', array( 'status' => 500 ) );
	}
}
