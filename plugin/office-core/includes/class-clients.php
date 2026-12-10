<?php
/**
 * Клиенты: пользователи с ролью office_client и их проекты (ТЗ, 3.6, 4.1).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- своя таблица, имя из Schema::table(), списки id приведены к int.

/**
 * Создание клиента, выбор проектов, смена пароля, удаление. Письма не отправляются: пароль задаёт и передаёт владелица.
 */
final class Clients {

	public const PASSWORD_MIN = 12;
	public const PASSWORD_MAX = 72;
	public const LOGIN_MIN    = 3;
	public const LOGIN_MAX    = 60;
	public const NAME_MAX     = 100;

	private const META_LAST  = 'office_last_login';
	private const META_COUNT = 'office_login_count';

	/**
	 * Подключает журнал входов: время последнего входа и число входов клиента (№ 289).
	 */
	public static function register(): void {
		add_action( 'wp_login', array( self::class, 'record_login' ), 10, 2 );
	}

	/**
	 * Записывает вход клиента по логину и паролю. Администратор и другие роли не отмечаются; вход по уже выданному cookie
	 * записью не считается.
	 *
	 * @param string   $login Логин.
	 * @param \WP_User $user  Вошедший пользователь.
	 */
	public static function record_login( string $login, \WP_User $user ): void {
		if ( ! in_array( Roles::CLIENT, (array) $user->roles, true ) ) {
			return;
		}
		update_user_meta( $user->ID, self::META_LAST, Schema::now() );
		update_user_meta( $user->ID, self::META_COUNT, 1 + (int) get_user_meta( $user->ID, self::META_COUNT, true ) );
	}

	/**
	 * Все клиенты по логину.
	 *
	 * @return list<array<string,mixed>>
	 */
	public static function all(): array {
		$users = get_users(
			array(
				'role'    => Roles::CLIENT,
				'orderby' => 'login',
				'order'   => 'ASC',
			)
		);
		$map   = self::memberships( array_map( static fn( $u ) => (int) $u->ID, $users ) );
		return array_map( static fn( $u ) => self::shape( $u, $map[ (int) $u->ID ] ?? array() ), $users );
	}

	/**
	 * Один клиент; чужие роли (в том числе администратор) не возвращаются.
	 *
	 * @param int $id Пользователь.
	 * @return array<string,mixed>|null
	 */
	public static function get( int $id ): ?array {
		$user = self::user( $id );
		if ( ! $user ) {
			return null;
		}
		$map = self::memberships( array( $id ) );
		return self::shape( $user, $map[ $id ] ?? array() );
	}

	/**
	 * Новый клиент.
	 *
	 * @param string $login    Логин.
	 * @param string $email    Почта.
	 * @param string $name     Имя для показа; пустое — логин.
	 * @param string $password Пароль, который передаст владелица.
	 * @param int[]  $projects Проекты.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( string $login, string $email, string $name, string $password, array $projects ) {
		$login = trim( $login );
		if ( ! preg_match( '/^[A-Za-z0-9._@-]{' . self::LOGIN_MIN . ',' . self::LOGIN_MAX . '}$/', $login ) ) {
			return Db::bad( 'office_bad_login', sprintf( 'Логин: от %d до %d знаков, латинские буквы, цифры и . _ - @ без пробелов.', self::LOGIN_MIN, self::LOGIN_MAX ) );
		}
		$email = sanitize_email( $email );
		if ( ! is_email( $email ) ) {
			return Db::bad( 'office_bad_email', 'Почта указана неверно.' );
		}
		$name  = Text::line( $name );
		$check = self::check_password( $password, $login );
		if ( true !== $check ) {
			return $check;
		}
		if ( Text::length( $name ) > self::NAME_MAX ) {
			return Db::bad( 'office_too_long', sprintf( 'Имя: не длиннее %d символов.', self::NAME_MAX ) );
		}
		$ids = self::check_projects( $projects );
		if ( is_wp_error( $ids ) ) {
			return $ids;
		}
		if ( username_exists( $login ) ) {
			return Db::conflict( 'office_login_taken', 'Такой логин уже есть.' );
		}
		if ( email_exists( $email ) ) {
			return Db::conflict( 'office_email_taken', 'Такая почта уже есть.' );
		}

		$id = wp_insert_user(
			array(
				'user_login'           => $login,
				'user_email'           => $email,
				'user_pass'            => $password,
				'display_name'         => '' === $name ? $login : $name,
				'role'                 => Roles::CLIENT,
				'show_admin_bar_front' => 'false',
			)
		);
		if ( is_wp_error( $id ) ) {
			return Db::bad( 'office_user_failed', 'Не удалось создать пользователя.' );
		}

		$set = self::set_projects( (int) $id, $ids );
		if ( is_wp_error( $set ) ) {
			require_once ABSPATH . 'wp-admin/includes/user.php';
			wp_delete_user( (int) $id );
			return $set;
		}
		return self::get( (int) $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Меняет проекты клиента целиком.
	 *
	 * @param int   $user_id  Клиент.
	 * @param int[] $projects Проекты.
	 * @return true|\WP_Error
	 */
	public static function set_projects( int $user_id, array $projects ) {
		$ids = self::check_projects( $projects );
		if ( is_wp_error( $ids ) ) {
			return $ids;
		}

		global $wpdb;
		$table = Schema::table( 'project_members' );
		$now   = Schema::now();

		$result = Db::transaction(
			static function () use ( $wpdb, $table, $user_id, $ids, $now ) {
				$keep = Db::ids( $ids );
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM $table WHERE user_id = %d AND project_id NOT IN ($keep)", $user_id ) ) );
				foreach ( $ids as $project_id ) {
					Db::ok(
						$wpdb->query(
							$wpdb->prepare(
								"INSERT IGNORE INTO $table (project_id, user_id, role, created_at) VALUES (%d, %d, 'client', %s)",
								$project_id,
								$user_id,
								$now
							)
						)
					);
				}
				return true;
			}
		);
		return $result;
	}

	/**
	 * Новый пароль клиента.
	 *
	 * @param int    $id       Клиент.
	 * @param string $password Пароль.
	 * @return true|\WP_Error
	 */
	public static function set_password( int $id, string $password ) {
		$user = self::user( $id );
		if ( ! $user ) {
			return Rest\Base::not_found( 'Клиент не найден. Обнови страницу.' );
		}
		$check = self::check_password( $password, $user->user_login );
		if ( true !== $check ) {
			return $check;
		}
		wp_set_password( $password, $id );
		// Старые сеансы клиента закрываются: пароль сменили не просто так.
		$sessions = \WP_Session_Tokens::get_instance( $id );
		$sessions->destroy_all();
		return true;
	}

	/**
	 * Удаляет клиента и его доступы. Пользователей с другими ролями не трогает.
	 *
	 * @param int $id Клиент.
	 * @return array{deleted:bool,id:int}|\WP_Error
	 */
	public static function delete( int $id ) {
		if ( ! self::user( $id ) ) {
			return Rest\Base::not_found( 'Клиент не найден. Обнови страницу.' );
		}
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/user.php';
		return Db::transaction(
			static function () use ( $wpdb, $id ) {
				Db::ok( $wpdb->delete( Schema::table( 'project_members' ), array( 'user_id' => $id ), array( '%d' ) ) );
				// Комментарии клиента остаются у владелицы (автор подписан «Удалённый пользователь»), его отметки и письма — нет.
				Db::ok( $wpdb->delete( Schema::table( 'comment_reads' ), array( 'user_id' => $id ), array( '%d' ) ) );
				Db::ok( $wpdb->delete( Schema::table( 'comment_notices' ), array( 'user_id' => $id ), array( '%d' ) ) );
				if ( ! wp_delete_user( $id ) ) {
					return Rest\Base::db_error();
				}
				return array(
					'deleted' => true,
					'id'      => $id,
				);
			}
		);
	}

	/**
	 * Пользователь, если он только клиент.
	 *
	 * @param int $id Пользователь.
	 */
	private static function user( int $id ): ?\WP_User {
		$user = $id > 0 ? get_userdata( $id ) : false;
		if ( ! $user || array( Roles::CLIENT ) !== array_values( $user->roles ) ) {
			return null;
		}
		return $user;
	}

	/**
	 * Проверка пароля: длина и отличие от логина.
	 *
	 * @param string $password Пароль.
	 * @param string $login    Логин.
	 * @return true|\WP_Error
	 */
	private static function check_password( string $password, string $login ) {
		$length = strlen( $password );
		if ( $length < self::PASSWORD_MIN || $length > self::PASSWORD_MAX ) {
			return Db::bad( 'office_bad_password', sprintf( 'Пароль: от %d до %d знаков.', self::PASSWORD_MIN, self::PASSWORD_MAX ) );
		}
		if ( false !== stripos( $password, $login ) ) {
			return Db::bad( 'office_bad_password', 'Пароль не должен содержать логин.' );
		}
		return true;
	}

	/**
	 * Проекты из запроса: настоящие корни проектов, без повторов.
	 *
	 * @param array<int,mixed> $projects Значения из запроса.
	 * @return int[]|\WP_Error
	 */
	private static function check_projects( array $projects ) {
		$ids = array_values( array_unique( array_filter( array_map( 'intval', $projects ), static fn( $i ) => $i > 0 ) ) );
		foreach ( $ids as $id ) {
			$row = Nodes::row( $id );
			if ( ! $row || 0 !== $row['depth'] ) {
				return Db::bad( 'office_bad_project', 'Проект не найден. Обнови страницу.' );
			}
		}
		return $ids;
	}

	/**
	 * Проекты клиентов: user_id => список проектов.
	 *
	 * @param int[] $user_ids Клиенты.
	 * @return array<int,int[]>
	 */
	private static function memberships( array $user_ids ): array {
		if ( ! $user_ids ) {
			return array();
		}
		global $wpdb;
		$table = Schema::table( 'project_members' );
		// phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- список id приведён к int.
		$rows = $wpdb->get_results( "SELECT user_id, project_id FROM $table WHERE user_id IN (" . Db::ids( $user_ids ) . ') ORDER BY project_id', ARRAY_A );
		$out  = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['user_id'] ][] = (int) $row['project_id'];
		}
		return $out;
	}

	/**
	 * Клиент в виде ответа API.
	 *
	 * @param \WP_User $user     Пользователь.
	 * @param int[]    $projects Его проекты.
	 * @return array<string,mixed>
	 */
	private static function shape( \WP_User $user, array $projects ): array {
		return array(
			'id'         => (int) $user->ID,
			'login'      => (string) $user->user_login,
			'email'      => (string) $user->user_email,
			'name'       => (string) $user->display_name,
			'projects'   => $projects,
			'created_at' => Db::iso( (string) $user->user_registered ),
			'last_login' => Db::iso( (string) get_user_meta( $user->ID, self::META_LAST, true ) ),
			'logins'     => (int) get_user_meta( $user->ID, self::META_COUNT, true ),
			'mail'       => Comment_Mail::client_enabled( (int) $user->ID ),
		);
	}
}
