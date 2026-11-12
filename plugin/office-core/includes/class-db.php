<?php
/**
 * Общие помощники для запросов в базу.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Транзакция, проверка результата запроса, список id для IN ().
 */
final class Db {

	/**
	 * Выполняет работу в транзакции. Ошибка запроса откатывает всё.
	 *
	 * @param callable $work Работа; бросает Db_Failure при ошибке запроса.
	 * @return mixed|\WP_Error
	 */
	public static function transaction( callable $work ) {
		global $wpdb;
		$wpdb->query( 'START TRANSACTION' ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		try {
			$result = $work();
		} catch ( Db_Failure $e ) {
			$wpdb->query( 'ROLLBACK' ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
			return Rest\Base::db_error();
		}
		if ( is_wp_error( $result ) ) {
			$wpdb->query( 'ROLLBACK' ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
			return $result;
		}
		$wpdb->query( 'COMMIT' ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		return $result ?? Rest\Base::db_error();
	}

	/**
	 * Проверка результата запроса внутри транзакции.
	 *
	 * @param mixed $result Ответ $wpdb.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function ok( $result ): void {
		if ( false === $result ) {
			throw new Db_Failure();
		}
	}

	/**
	 * Список id для IN (): только целые числа.
	 *
	 * @param int[] $ids Id.
	 */
	public static function ids( array $ids ): string {
		$ids = array_map( 'intval', $ids );
		return $ids ? implode( ',', $ids ) : '0';
	}

	/**
	 * DATETIME в UTC → ISO 8601.
	 *
	 * @param string|null $value Значение из базы.
	 */
	public static function iso( ?string $value ): ?string {
		return $value ? str_replace( ' ', 'T', $value ) . 'Z' : null;
	}

	/**
	 * ISO 8601 → DATETIME в UTC; null, если строка не разобрана.
	 *
	 * @param mixed $value Значение от клиента.
	 */
	public static function from_iso( mixed $value ): ?string {
		if ( ! is_string( $value ) || '' === $value ) {
			return null;
		}
		try {
			return ( new \DateTimeImmutable( $value ) )->setTimezone( new \DateTimeZone( 'UTC' ) )->format( 'Y-m-d H:i:s' );
		} catch ( \Exception $e ) {
			return null;
		}
	}

	/**
	 * Ошибка 400.
	 *
	 * @param string $code    Код.
	 * @param string $message Сообщение.
	 */
	public static function bad( string $code, string $message ): \WP_Error {
		return new \WP_Error( $code, $message, array( 'status' => 400 ) );
	}

	/**
	 * Ошибка 409.
	 *
	 * @param string              $code    Код.
	 * @param string              $message Сообщение.
	 * @param array<string,mixed> $data    Дополнительные данные ответа.
	 */
	public static function conflict( string $code, string $message, array $data = array() ): \WP_Error {
		return new \WP_Error( $code, $message, array( 'status' => 409 ) + $data );
	}
}
